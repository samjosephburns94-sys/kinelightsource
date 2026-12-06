import type { ChanRange, Role } from './types';

/**
 * Which kinds of channel move smoothly through a cue's fade, and which jump to their new value when the fade starts.
 * Dimmers, colour mixing, pan / tilt, zoom, focus, iris and frost always fade. These are the ones you can choose.
 * Saved in the show, so the backup Mac and a collated show fade the same way.
 */
export type FadeKind = 'blades' | 'rotation' | 'other' | 'colorWheel' | 'gobo' | 'prism' | 'shutter';
export type FadeKinds = Record<FadeKind, boolean>;

export const fadeKindInfo: { kind: FadeKind; label: string; note: string; roles: Role[] }[] = [
  { kind: 'blades', label: 'Shutter blades', note: 'Framing blades and blade rotation slide to their new place.', roles: ['blade', 'bladeAngle'] },
  { kind: 'rotation', label: 'Gobo rotation and spin', note: 'Rotation speeds ramp up and down instead of jumping.', roles: ['goboRotation', 'spin'] },
  { kind: 'other', label: 'Other channels', note: 'Pixel and flower colours, extra dimmers, pan / tilt speed and anything without a named job.', roles: ['generic', 'speed'] },
  { kind: 'colorWheel', label: 'Colour wheels', note: 'The wheel turns through the colours in between. Off = it jumps straight to the colour.', roles: ['colorWheel'] },
  { kind: 'gobo', label: 'Gobo wheels', note: 'The wheel turns through the gobos in between. Off = it jumps straight to the gobo.', roles: ['gobo'] },
  { kind: 'prism', label: 'Prism', note: 'Prism channels move through their values.', roles: ['prism'] },
  { kind: 'shutter', label: 'Shutter / strobe', note: 'Strobe speed ramps. Open and closed still jump, so a fade never flashes through a strobe.', roles: ['strobe'] },
];
export const defaultFadeKinds: FadeKinds = { blades: true, rotation: true, other: true, colorWheel: false, gobo: false, prism: false, shutter: false };

const kindOfRole = new Map<Role, FadeKind>();
for (const k of fadeKindInfo) for (const r of k.roles) kindOfRole.set(r, k.kind);

/** The show's choice (set from the show every time it changes, so the engine reads it without a lookup). */
export const fadeStore: { kinds: FadeKinds } = { kinds: { ...defaultFadeKinds } };
export const fadeKindsOf = (saved: Partial<FadeKinds> | undefined): FadeKinds => ({ ...defaultFadeKinds, ...(saved || {}) });
const fadeKinds = () => fadeStore.kinds;

const rangeAt = (ranges: ChanRange[] | undefined, v: number) => ranges?.find((r) => v >= r.d[0] && v <= r.d[1]);
/**
 * Does this channel fade from `a` to `b`? Only if its kind is switched on — and, when the channel is split into
 * labelled ranges (open / strobe / macro…), only inside one range: going from one range to another always jumps,
 * so a fade never passes through things in between that aren't wanted (a strobe, a reset).
 */
export function fadesBetween(role: Role, ranges: ChanRange[] | undefined, a: number, b: number): boolean {
  const kind = kindOfRole.get(role);
  if (!kind || !fadeKinds()[kind]) return false;
  // Wheels switched on turn through their slots: that's the point of the switch.
  if (kind === 'colorWheel' || kind === 'gobo' || !ranges?.length) return true;
  const ra = rangeAt(ranges, a), rb = rangeAt(ranges, b);
  if (ranges.length === 1) return true;
  return !!ra && ra === rb;
}
