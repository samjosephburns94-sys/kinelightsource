import { detectSfx } from './sfx';
import type { ChanRange, Fixture, FixtureKind, Profile, ProfileMode, Role } from './types';

export const roleLabels: Record<Role, string> = {
  intensity: 'Dimmer', intensityFine: 'Dimmer fine', red: 'Red', green: 'Green', blue: 'Blue', white: 'White', amber: 'Amber',
  uv: 'UV', lime: 'Lime', cyan: 'Cyan', magenta: 'Magenta', yellow: 'Yellow', cto: 'CTO / CCT', pan: 'Pan', panFine: 'Pan fine',
  tilt: 'Tilt', tiltFine: 'Tilt fine', speed: 'P/T speed', strobe: 'Strobe / shutter', zoom: 'Zoom', focus: 'Focus', iris: 'Iris',
  frost: 'Frost', prism: 'Prism', gobo: 'Gobo', goboRotation: 'Gobo rotation', colorWheel: 'Colour wheel', spin: 'Pan / tilt spin', blade: 'Framing blade', bladeAngle: 'Blade angle / rotation', control: 'Control / reset',
  fine: 'Fine (16-bit)', generic: 'Other',
};
export const roleOrder = Object.keys(roleLabels) as Role[];
export const colorRoles: Role[] = ['red', 'green', 'blue', 'white', 'amber', 'uv', 'lime', 'cyan', 'magenta', 'yellow'];

/** A pan or tilt channel that spins the head round and round rather than pointing it. */
export const isSpinName = (raw: string) => { const n = raw.toLowerCase(); return /(pan|tilt|p\/t)/.test(n) && /spin|rotat|endless|infinite|continu|\b360\b/.test(n) && !/speed|time/.test(n.replace(/rotation speed|spin speed/, '')); };

const word = (n: string, w: string) => new RegExp(`(^|[^a-z])${w}([^a-z]|$)`).test(n);

/** Guess what a channel does from its name. */
export function detectRole(raw: string): Role {
  const n = raw.toLowerCase().trim();
  const fine = /fine|lsb|16.?bit|\blo\b/.test(n);
  // Endless pan / tilt ("Pan Spin", "Tilt Continuous Rotation") is its own thing: not where the light points.
  if (isSpinName(n)) return 'spin';
  if (word(n, 'pan') && !/speed|time/.test(n)) return fine ? 'panFine' : 'pan';
  if (word(n, 'tilt') && !/speed|time/.test(n)) return fine ? 'tiltFine' : 'tilt';
  if (/(pan|tilt|p\/t|pt).*(speed|time)|movement speed/.test(n)) return 'speed';
  if ((/(dimmer|intensity|master)/.test(n) || word(n, 'dim')) && !/(speed|curve|mode|response|delay)/.test(n)) return fine ? 'intensityFine' : 'intensity';
  if (fine) return 'fine';
  // Framing shutters ("Blade 1A", "Shutter 3 Rot", "Framing Rotation"): before strobe, which a plain "Shutter" is.
  if (/(blade|framing|shaper)/.test(n) || /shutter\s*\d/.test(n)) { if (/macro|speed|mode|time|program/.test(n)) return 'control'; if (!/strobe/.test(n)) return /rot|angle|swivel/.test(n) ? 'bladeAngle' : 'blade'; }
  if (/(colou?r)\s*(wheel|macro|preset)|macro/.test(n)) return 'colorWheel';
  if (/\bcto\b|\bctc\b|\bcct\b|colou?r temp/.test(n)) return 'cto';
  if (word(n, 'uv') || /ultra.?violet/.test(n)) return 'uv';
  for (const c of ['red', 'green', 'blue', 'white', 'amber', 'lime', 'cyan', 'magenta', 'yellow'] as const) if (word(n, c)) return c;
  if (/warm|cool|cold/.test(n) && /white|ww|cw/.test(n)) return 'white';
  if (/strobe|shutter/.test(n)) return 'strobe';
  if (word(n, 'zoom')) return 'zoom';
  if (word(n, 'focus')) return 'focus';
  if (word(n, 'iris')) return 'iris';
  if (/frost|diffus/.test(n)) return 'frost';
  if (/prism/.test(n)) return 'prism';
  if (/gobo/.test(n)) return /rot|index|spin/.test(n) ? 'goboRotation' : 'gobo';
  if (/reset|control|lamp|function|mode|program|sound|auto/.test(n)) return 'control';
  return 'generic';
}

/** Roles Kinelight reads better than it used to (spin, framing blades): a saved role is swapped for these. */
export function upgradeRole(name: string, saved: Role): Role {
  const r = detectRole(name);
  return r === 'spin' || r === 'blade' || r === 'bladeAngle' ? r : saved;
}

export function rolesFor(names: string[], hints?: Record<string, Role>): Role[] {
  return demoteSecondary(names, names.map((name) => { const h = hints?.[name]; return h ? upgradeRole(name, h) : detectRole(name); }));
}

/**
 * A second light source built into a fixture with its own dimmer, shutter and colour channels — a Robe Spiider's
 * flower effect, a pixel ring. Named "Flower …" or "Pixel …".
 */
export const isSecondaryName = (name: string) => /(^|[^a-z])(flower|pixels?)([^a-z]|$)/i.test(name || '');
/** What a secondary channel is, from its name: its shutter or its dimmer (so home can close it / put it out). */
export const secondaryPart = (name: string): 'shutter' | 'dimmer' | null => (!isSecondaryName(name) ? null : /shutter|strobe/i.test(name) ? 'shutter' : /dimmer|intensity|master/i.test(name) ? 'dimmer' : null);
const secondaryRoles = new Set<Role>(['intensity', 'intensityFine', 'strobe', 'red', 'green', 'blue', 'white', 'amber', 'uv', 'lime', 'cyan', 'magenta', 'yellow']);
/**
 * When a light has a main dimmer / shutter / colour AND a "Flower …" or "Pixel …" one, intensity, the shutter and colour
 * drive only the main channels (Master Dimmer, Shutter, Red / Green / Blue). The secondary ones become plain channels:
 * they sit at their home values and are set by hand on Channels. A light whose only colour or dimmer is its pixels
 * keeps them.
 */
export function demoteSecondary(names: string[], roles: Role[]): Role[] {
  const main = new Set(roles.filter((_, i) => !isSecondaryName(names[i] || '')));
  return roles.map((r, i) => (secondaryRoles.has(r) && isSecondaryName(names[i] || '') && main.has(r) ? 'generic' : r));
}

const colourLetter: Record<string, string> = { R: 'Red', G: 'Green', B: 'Blue', W: 'White', A: 'Amber', L: 'Lime', C: 'Cyan', M: 'Magenta', Y: 'Yellow', U: 'UV' };
/** A blank layout ("Channel 1", "Channel 2"…, "Unused 3"). */
export const isBlankLayout = (names: string[]) => names.length > 1 && names.every((n) => /^(channel|ch|unused|dmx)\s*\d+$/i.test(n.trim()) || !n.trim());

/**
 * A layout worked out from the mode's name when the library gives none: "RGBWL (16 cell), 80 DMX" is 16 cells of
 * Red, Green, Blue, White, Lime → "Red 1, Green 1, Blue 1, White 1, Lime 1, Red 2…". Only when the colours times the
 * cells come to exactly the channel count, so it never guesses a layout that doesn't add up.
 */
export function inferLayout(modeName: string, channels: number): string[] | null {
  const m = (modeName || '').toUpperCase().replace(/\+/g, '').match(/\b(RGB(?:UV|[WALCMYU])*)\b/);
  if (!m) return null;
  const letters: string[] = [];
  for (let i = 0; i < m[1].length; i++) {
    if (m[1].startsWith('UV', i)) { letters.push('U'); i++; continue; }
    if (!colourLetter[m[1][i]]) return null;
    letters.push(m[1][i]);
  }
  if (!letters.length || channels % letters.length) return null;
  const cells = channels / letters.length;
  const said = Number((modeName.match(/(\d+)\s*(?:-|\s)?(?:cells?|px|pixels?|segments?|sections?|zones?)/i) || modeName.match(/(?:cells?|pixels?|segments?)\s*(\d+)/i) || [])[1]);
  if (said && said !== cells) return null;
  const out: string[] = [];
  for (let c = 1; c <= cells; c++) for (const l of letters) out.push(cells > 1 ? `${colourLetter[l]} ${c}` : colourLetter[l]);
  return out;
}

export function fixtureRoles(f: Fixture): Role[] {
  if (f.roles && f.roles.length === f.channels) return f.roles;
  const names = Array.from({ length: f.channels }, (_, i) => f.channelNames[i] || `Channel ${i + 1}`);
  return rolesFor(names);
}

export type Caps = {
  intensity: number[]; intensityFine: number[];
  color: Partial<Record<Role, number[]>>; hasColor: boolean; hasRGB: boolean;
  pan: number; panFine: number; tilt: number; tiltFine: number; hasPosition: boolean;
  strobe: number[]; zoom: number[]; other: number[];
  colorWheel: number[]; gobo: number[]; goboRotation: number[]; prism: number[]; frost: number[];
};

const capsCache = new WeakMap<Fixture, Caps>();
export function caps(f: Fixture): Caps {
  const cached = capsCache.get(f); if (cached) return cached;
  const roles = fixtureRoles(f);
  const idx = (r: Role) => roles.flatMap((x, i) => (x === r ? [i] : []));
  const color: Partial<Record<Role, number[]>> = {};
  for (const r of colorRoles) { const list = idx(r); if (list.length) color[r] = list; }
  const pan = roles.indexOf('pan'), tilt = roles.indexOf('tilt');
  const handled = new Set<number>([...idx('intensity'), ...idx('intensityFine'), ...Object.values(color).flat(), pan, tilt, roles.indexOf('panFine'), roles.indexOf('tiltFine'), ...idx('strobe'), ...idx('zoom'), ...idx('fine')]);
  const c: Caps = {
    intensity: idx('intensity'), intensityFine: idx('intensityFine'), color,
    hasColor: Object.keys(color).length > 0, hasRGB: !!(color.red && color.green && color.blue),
    pan, panFine: roles.indexOf('panFine'), tilt, tiltFine: roles.indexOf('tiltFine'), hasPosition: pan >= 0 && tilt >= 0,
    strobe: idx('strobe'), zoom: idx('zoom'),
    colorWheel: idx('colorWheel'), gobo: idx('gobo'), goboRotation: idx('goboRotation'), prism: idx('prism'), frost: idx('frost'),
    other: roles.map((_, i) => i).filter((i) => !handled.has(i)),
  };
  capsCache.set(f, c);
  return c;
}

export function kindFor(categories: string[], roles: Role[], name = '', manufacturer = ''): FixtureKind {
  const cats = categories.join(' ').toLowerCase() + ' ' + name.toLowerCase();
  if (/\bpyro\b|\bsmoke\b|\bhazer\b|\bswitch\b/.test(categories.join(' ').toLowerCase()) || detectSfx(name, manufacturer)) return 'sfx';
  if (roles.includes('pan') && roles.includes('tilt')) return 'mover';
  if (/strobe|blinder/.test(cats)) return 'strobe';
  if (/bar|batten|pixel/.test(cats)) return 'bar';
  if (/wash/.test(cats)) return 'wash';
  const hasColor = roles.some((r) => colorRoles.includes(r));
  if (hasColor) return 'par';
  if (roles.length <= 2 && roles.includes('intensity')) return 'dimmer';
  return 'other';
}
export const kindLabels: Record<FixtureKind, string> = { mover: 'Moving head', wash: 'Wash', par: 'LED par', bar: 'LED bar', strobe: 'Strobe / blinder', dimmer: 'Dimmer', sfx: 'Pyro & SFX', other: 'Other' };

export function modeChannelNames(profile: Profile, mode: ProfileMode): string[] {
  if (mode.channelNames?.length) return mode.channelNames;
  // Legacy index without per-mode lists: fall back to the profile's channel list, padded.
  return Array.from({ length: mode.channels }, (_, i) => profile.channels[i] || `Channel ${i + 1}`);
}

export function homeValuesFor(roles: Role[], given?: number[]): number[] {
  return roles.map((r, i) => (given && given[i] != null ? given[i] : r === 'pan' || r === 'tilt' ? 128 : 0));
}

/** Bump when the standard home changes, so patched fixtures are re-homed when the show loads. */
export const HOME_V = 5;

const mid = (r: ChanRange) => Math.round((r.d[0] + r.d[1]) / 2);
/** The value that does nothing on a channel: "stop", "no rotation", "no function", "normal", "off"… from its labelled ranges. */
export function neutralValue(ranges: ChanRange[] | undefined): number | null {
  if (!ranges?.length) return null;
  const quiet = /^(stop|no (function|rotation|rot|spin|movement|effect|macro|program|prism)|normal|off\b|standard|default|idle|none|static|disabled?|nothing|null|open\b)|\b(no rotation|no spin|stopped|stop)\b/;
  const r = ranges.find((x) => x.t === 'open') || ranges.find((x) => quiet.test(x.l.toLowerCase().trim())) || ranges.find((x) => x.s && x.s[0] === 0 && x.s[1] === 0);
  return r ? mid(r) : null;
}

/**
 * A shutter range a library files under "open" that isn't plain open: "Open Pulse", "Pulse open", "Open (random
 * strobe)"… — a strobe effect. Sitting a shutter there makes the light pulse.
 */
export const isPulseOpen = (r: ChanRange) => /puls|strob|random|rnd|ramp|burst|lightning|effect/i.test(r.l);

/**
 * The shutter's open value: the top of its LAST plain "open" range (255 on most lights). Libraries often list several
 * "Open" gaps between the strobe ranges (Ayrton: 11–20, 118–126, 181–191, 246–255) and not every light agrees on the
 * low ones — the top one is open on all of them.
 */
export function shutterOpen(ranges: ChanRange[] | undefined): number | null {
  const opens = (ranges || []).filter((r) => r.t === 'open' && !isPulseOpen(r));
  if (!opens.length) return null;
  return opens.reduce((a, b) => (b.d[1] > a.d[1] ? b : a)).d[1];
}

/** An "open" / "no gobo" / "white" / "off" value on a channel, from its labelled ranges. */
function openValue(ranges: ChanRange[] | undefined, extra?: RegExp): number | null {
  if (!ranges?.length) return null;
  const open = ranges.find((r) => r.t === 'open') || (extra ? ranges.find((r) => extra.test(r.l.toLowerCase())) : undefined);
  return open ? mid(open) : null;
}

/**
 * Kinelight's standard home for every light, whatever the library says:
 * pan and tilt in the middle (50%), dimmer out, shutter open, colour white (RGB/W full, colour wheel open, CMY out),
 * gobo open, prism out, zoom and focus halfway. Every other channel goes to the value its ranges label as doing nothing
 * (pan/tilt spin "stop", gobo rotation "no rotation", "no function"…), or else the library's own home value.
 * Where a shutter, colour wheel or gobo channel has no labelled ranges, the library's own value is kept too. A light with no dimmer channel is dark at home
 * because its virtual dimmer is at 0, so its colour can sit at white like any other light.
 */
export function standardHome(roles: Role[], ranges?: Record<number, ChanRange[]>, given?: number[], names?: string[]): number[] {
  return roles.map((r, i) => {
    const rs = ranges?.[i], lib = given?.[i] ?? 0;
    // A flower effect / pixel ring beside the main light is off at home: its shutter closed, its dimmer out.
    if (r === 'generic' && names) { const part = secondaryPart(names[i] || ''); if (part === 'shutter') { const closed = rs?.find((x) => x.t === 'closed'); return closed ? mid(closed) : 0; } if (part === 'dimmer') return 0; }
    switch (r) {
      case 'pan': case 'tilt': return 128;
      case 'zoom': case 'focus': return 128;
      case 'blade': return 0;
      case 'bladeAngle': return 128;
      case 'red': case 'green': case 'blue': case 'white': return 255;
      case 'strobe': return shutterOpen(rs) ?? openValue(rs) ?? lib;
      case 'colorWheel': return openValue(rs, /^(open|white|no colou?r)/) ?? lib;
      case 'gobo': return openValue(rs, /^(open|no gobo)/) ?? lib;
      case 'prism': return openValue(rs, /^(open|off|no prism|out)/) ?? neutralValue(rs) ?? 0;
      case 'intensity': case 'intensityFine': case 'panFine': case 'tiltFine': case 'fine': return 0;
      case 'cyan': case 'magenta': case 'yellow': case 'amber': case 'uv': case 'lime': return 0;
      // Control channels never send their library value (it could be a reset or lamp off) unless it's labelled as doing nothing.
      case 'control': return neutralValue(rs) ?? 0;
      // Spin, gobo rotation, speed, iris, frost and anything else: the value labelled as doing nothing, else the library's own.
      // When the labels only start above 0 (an animation wheel from 8, chase patterns from 10), 0 is "out / nothing".
      default: return rs?.length && Math.min(...rs.map((x) => x.d[0])) > 0 ? 0 : neutralValue(rs) ?? lib;
    }
  });
}

/** Templates for the profile builder. */
export const profileTemplates: { name: string; kind: FixtureKind; channels: string[] }[] = [
  { name: 'Dimmer', kind: 'dimmer', channels: ['Dimmer'] },
  { name: 'RGB', kind: 'par', channels: ['Red', 'Green', 'Blue'] },
  { name: 'RGBW', kind: 'par', channels: ['Red', 'Green', 'Blue', 'White'] },
  { name: 'Dimmer + RGB + Strobe', kind: 'par', channels: ['Dimmer', 'Red', 'Green', 'Blue', 'Strobe'] },
  { name: 'RGBAW + UV', kind: 'par', channels: ['Dimmer', 'Red', 'Green', 'Blue', 'Amber', 'White', 'UV', 'Strobe'] },
  { name: 'Moving head wash', kind: 'mover', channels: ['Pan', 'Pan fine', 'Tilt', 'Tilt fine', 'P/T speed', 'Dimmer', 'Strobe', 'Red', 'Green', 'Blue', 'White', 'Zoom'] },
  { name: 'Flame projector', kind: 'sfx', channels: ['Safety', 'Fire'] },
  { name: 'Confetti launcher', kind: 'sfx', channels: ['Fire'] },
  { name: 'Hazer', kind: 'sfx', channels: ['Haze output', 'Fan'] },
  { name: 'Moving head spot', kind: 'mover', channels: ['Pan', 'Pan fine', 'Tilt', 'Tilt fine', 'P/T speed', 'Dimmer', 'Shutter', 'Colour wheel', 'Gobo', 'Gobo rotation', 'Prism', 'Focus', 'Zoom', 'Frost'] },
];

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
}
export function rgbToHex([r, g, b]: number[]): string {
  return '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
}
export function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
  return ([[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]] as [number, number, number][])[((i % 6) + 6) % 6];
}
export function rgbToHsv([r, g, b]: number[]): [number, number, number] {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, max ? d / max : 0, max];
}

/** Does this thing make light at all? A hoist, a switch or any device with no dimmer, colour or shutter does not —
 *  so it shows no beam, and looks leave it alone. */
export function emitsLight(f: Fixture): boolean {
  const c = caps(f);
  return c.intensity.length > 0 || c.hasColor || c.colorWheel.length > 0 || c.strobe.length > 0;
}
