import type { Fixture } from './types';

// Two kinds of device. Pyro: anything that is armed and fired — switch packs, launchers, flame, confetti, CO2, cold spark.
// Special effects: anything set to a level — smoke, haze, fans, bubbles.
// Pyro devices only ever output when the master is armed, the device is armed and you are firing it.

/** The pyro system disarms itself this long after arming. */
export const AUTO_DISARM_MS = 10 * 60 * 1000;

export type SfxType = 'pyro' | 'flame' | 'confetti' | 'co2' | 'spark' | 'switch' | 'wind' | 'haze' | 'fog' | 'bubble';
export type SfxConfig = {
  type: SfxType; fireChannel: number; fireValue: number; safetyChannel: number | null; safetyValue: number; mode: 'hold' | 'pulse'; pulseMs: number;
  /**
   * What each channel is for (by channel index). 'output' channels are the ones you play on the timeline (haze output,
   * a fire channel, each circuit of a switch pack); 'fixed' channels are set once and stay (a hazer's fan, a spark
   * machine's height); 'safety' is sent automatically while armed; 'off' is never sent. Missing = worked out from the name.
   */
  chanUse?: Record<number, ChanUse>;
  /** Values (0–255) for the 'fixed' channels. They stay put — the timeline and looks never change them. */
  fixed?: Record<number, number>;
};
export type ChanUse = 'output' | 'fixed' | 'safety' | 'off' | 'light';
export const chanUseLabels: Record<ChanUse, string> = { output: 'Timeline', fixed: 'Fixed', safety: 'Safety', off: 'Not used', light: 'Light' };

export const sfxLabels: Record<SfxType, string> = { pyro: 'Pyro launcher / firing module', flame: 'Flame', confetti: 'Confetti / streamer launcher', co2: 'CO₂ / cryo jet', spark: 'Cold spark', switch: 'Switch pack / relay', wind: 'Fan / wind machine', haze: 'Hazer', fog: 'Smoke / fog machine', bubble: 'Bubbles' };
/** Special effects (set to a level) — everything else is pyro (armed and fired). */
export const atmosTypes: SfxType[] = ['fog', 'haze', 'wind', 'bubble'];
export const pyroTypes: SfxType[] = ['switch', 'pyro', 'confetti', 'flame', 'co2', 'spark'];
export const isFiring = (t: SfxType) => !atmosTypes.includes(t);

const patterns: [SfxType, RegExp][] = [
  ['flame', /flame|fire ?jet|fireball|dragon|flambeau/],
  ['confetti', /confetti|streamer|snow ?machine|snowfall/],
  ['fog', /cryofog|low ?fog|smoke ?jet|vesuvio|geyser|hurricane|nimbus|cumulus|fogger|ice ?fog|dry ?ice|fog ?jet|vertical ?fog/],
  ['co2', /co2|co₂|cryo|\bjet\b/],
  ['spark', /sparkular|cold ?spark|spark ?machine|sparkler|stage ?spark/],
  ['switch', /switch ?pack|relay|smart ?switch|power ?switch|dmx ?switch|socket ?pack|\bswitch\b/],
  ['pyro', /pyro|gerb|\bmine\b|comet|airburst|firework|launcher|firing ?module/],
  ['wind', /wind ?machine|instant air|blower|\bfan\b|\bfans\b/],
  ['haze', /haze|hazer|haser|atmospher/],
  ['fog', /fog|smoke|low ?fog|ground ?fog/],
  ['bubble', /bubble|foam ?machine/],
];

/** Makers whose whole range is special effects, and what their products usually are. */
export const sfxBrands: Record<string, SfxType> = {
  magicfx: 'co2', 'magic fx': 'co2', showven: 'spark', explo: 'flame', galaxis: 'flame', 'look solutions': 'fog', mdg: 'haze', hazebase: 'haze',
  'smoke factory': 'fog', ultratec: 'haze', antari: 'fog', 'le maitre': 'pyro', 'reel efx': 'haze', jem: 'fog', swefog: 'fog', stageflame: 'flame', 'tbf pyrotec': 'pyro', 'flash art': 'confetti',
};

export function detectSfx(text: string, manufacturer = ''): SfxType | null {
  const t = text.toLowerCase();
  for (const [type, re] of patterns) if (re.test(t)) return type;
  return sfxBrands[manufacturer.trim().toLowerCase()] || null;
}

export function sfxConfig(f: Fixture, categories: string[] = []): SfxConfig {
  if (f.sfx) return f.sfx;
  const cats = categories.join(' ').toLowerCase();
  const type = detectSfx(`${f.model} ${f.name}`, f.manufacturer) || (cats.includes('hazer') ? 'haze' : cats.includes('smoke') ? 'fog' : 'pyro');
  const names = f.channelNames.map((n) => n.toLowerCase());
  const safety = names.findIndex((n) => /safety|arm|enable|interlock|ignit.*ready/.test(n));
  let fire = names.findIndex((n, i) => i !== safety && /fire|trigger|shot|ignit|launch|output|blast|flame|valve|dmx|intensity|dimmer|pump|volume|switch|relay/.test(n));
  if (fire < 0) fire = safety === 0 && names.length > 1 ? 1 : 0;
  return { type, fireChannel: fire, fireValue: 255, safetyChannel: safety >= 0 ? safety : null, safetyValue: 255, mode: type === 'confetti' || type === 'pyro' ? 'pulse' : 'hold', pulseMs: type === 'confetti' ? 400 : 250 };
}

/** Starter profiles for the library and profile builder. */
export const sfxTemplates: { name: string; categories: string[]; channels: string[] }[] = [
  { name: 'Flame Projector', categories: ['Effect', 'Pyro'], channels: ['Safety', 'Fire'] },
  { name: 'Confetti Launcher', categories: ['Effect', 'Pyro'], channels: ['Fire'] },
  { name: 'CO2 Jet', categories: ['Effect', 'Pyro'], channels: ['Fire'] },
  { name: 'Cold Spark Machine', categories: ['Effect', 'Pyro'], channels: ['Fire', 'Height', 'Safety'] },
  { name: 'Hazer', categories: ['Hazer'], channels: ['Haze output', 'Fan'] },
  { name: 'Fog Machine', categories: ['Smoke'], channels: ['Fog output'] },
  { name: 'Smoke Machine with Fan', categories: ['Smoke'], channels: ['Smoke output', 'Fan'] },
  { name: 'Low Fog Machine', categories: ['Smoke'], channels: ['Fog output'] },
  { name: 'Vertical Fog Jet (RGB)', categories: ['Smoke'], channels: ['Fog', 'Red', 'Green', 'Blue', 'Dimmer'] },
  { name: 'Wind Machine', categories: ['Effect'], channels: ['Fan speed'] },
  { name: 'Bubble Machine', categories: ['Effect'], channels: ['Bubbles', 'Fan'] },
  { name: 'Switch Pack (4 way)', categories: ['Effect', 'Switch'], channels: ['Switch 1', 'Switch 2', 'Switch 3', 'Switch 4'] },
];

/**
 * A smoke / haze output channel by its name ("Fog", "Smoke output", "Haze 2"…), or -1. Lights with one built in
 * (a Chauvet Vesuvio or Geyser) keep their LEDs as a light and put the fog channel in Pyro & SFX.
 */
export function fogChannel(names: string[]): number {
  return names.findIndex((n) => /^(fog|smoke|haze|mist|vapou?r|co2 fog)( ?(output|amount|volume|level|burst|blast|pump))?( ?\d+)?$/i.test(n.trim()));
}
const lightChannel = /^(red|green|blue|white|amber|uv|lime|cyan|magenta|yellow|cto|dimmer|intensity|master|colou?r|shutter|strobe|auto|program|macro|pan|tilt|zoom|led|chase|speed)/i;

/** A Pyro & SFX device, or a light with a smoke / haze output in Pyro & SFX. */
export const isSfx = (f: Fixture) => f.kind === 'sfx' || !!f.sfx;
/** A light that has a smoke / haze output (its LEDs stay a light). */
export const isHybrid = (f: Fixture) => f.kind !== 'sfx' && !!f.sfx;

/**
 * Give a light with a built-in smoke / haze output its Pyro & SFX settings (the light part stays as it is).
 * Returns the fixture unchanged if it has none (or already has them).
 */
export function withFog(f: Fixture): Fixture {
  if (f.kind === 'sfx' || f.sfx) return f;
  const fog = fogChannel(f.channelNames);
  if (fog < 0) return f;
  const chanUse: Record<number, ChanUse> = {};
  f.channelNames.forEach((n, i) => { chanUse[i] = i === fog ? 'output' : /fog ?fan|smoke ?fan|haze ?fan|^fan/i.test(n) ? 'fixed' : 'light'; });
  const type: SfxType = /haze/i.test(f.channelNames[fog]) ? 'haze' : 'fog';
  return { ...f, sfx: { type, fireChannel: fog, fireValue: 255, safetyChannel: null, safetyValue: 255, mode: 'hold', pulseMs: 250, chanUse } };
}

/** Is this a pure smoke / haze machine (a fog output and nothing that's a light)? */
export function isPureFog(names: string[]): boolean {
  const fog = fogChannel(names);
  return fog >= 0 && !names.some((n, i) => i !== fog && lightChannel.test(n.trim()));
}

/** What a device's channel is for: set by hand in the device's settings, or worked out from its name. */
export function channelUse(f: Fixture, i: number, cfg: SfxConfig = sfxConfig(f)): ChanUse {
  const set = cfg.chanUse?.[i];
  if (set) return set;
  if (f.kind !== 'sfx') return i === cfg.fireChannel ? 'output' : 'light';
  if (i === cfg.safetyChannel) return isFiring(cfg.type) ? 'safety' : 'fixed';
  const n = (f.channelNames[i] || '').toLowerCase();
  if (isFiring(cfg.type)) {
    if (i === cfg.fireChannel) return 'output';
    // Switch packs and firing modules: every switch / circuit / cue channel is something you fire.
    if (/switch|circuit|relay|channel|cue|\bout|fire|trigger|shot|ignit|launch|valve/.test(n)) return 'output';
    return 'fixed';
  }
  // Special effects: the output (haze, smoke, bubbles) is played on the timeline; fans and settings stay where they're set.
  if (/fan|speed|blower|motor|wind/.test(n) || cfg.type === 'wind') return 'fixed';
  if (i === cfg.fireChannel || /output|haze|fog|smoke|volume|pump|bubble|intensity|dimmer|dmx/.test(n)) return 'output';
  return 'fixed';
}

/** The channels you can play on the timeline. */
export function outputChannels(f: Fixture, cfg: SfxConfig = sfxConfig(f)): number[] {
  return f.channelNames.map((_, i) => i).filter((i) => channelUse(f, i, cfg) === 'output');
}

/** A channel's DMX address, as "U.addr". */
export const chanAddress = (f: Fixture, i: number) => `${f.universe + 1}.${f.address + i}`;

/** One channel a timeline event fires: on which device, at what value (0–255), for how long (seconds). */
export type EventChannel = { f: Fixture; ch: number; value: number; dur: number; pyro: boolean };

/**
 * Every channel a Pyro & SFX timeline event fires. Channels chosen in the event's settings; otherwise every
 * timeline channel of each device (special effects at the event's level), for the event's length.
 */
export function eventChannels(ev: import('./types').TimelineEvent, show: import('./types').ShowState): EventChannel[] {
  const ids = ev.group != null ? (show.groups.find((g) => g.id === ev.group)?.fixtureIds || []) : ev.ref != null ? [ev.ref] : [];
  const out: EventChannel[] = [];
  const dur = ev.duration && ev.duration > 0 ? ev.duration : 0.5;
  for (const id of ids) {
    const f = show.fixtures.find((x) => x.id === id);
    if (!f || !isSfx(f)) continue;
    const cfg = sfxConfig(f), pyro = isFiring(cfg.type);
    const chosen = ev.fire?.[id];
    if (chosen) {
      for (const [k, c] of Object.entries(chosen)) {
        const ch = Number(k);
        if (ch < 0 || ch >= f.channels) continue;
        out.push({ f, ch, value: Math.max(0, Math.min(255, Math.round(c.value))), dur: c.dur && c.dur > 0 ? c.dur : dur, pyro });
      }
    } else {
      for (const ch of outputChannels(f, cfg)) out.push({ f, ch, value: pyro ? (ch === cfg.fireChannel ? cfg.fireValue : 255) : Math.round((ev.level ?? 1) * 255), dur, pyro });
    }
  }
  return out;
}

/** Short text for a list of channels: "ch 1, 3 · 4.12, 4.14". */
export function channelSummary(list: EventChannel[]): string {
  if (!list.length) return 'no channels';
  const devs = new Set(list.map((c) => c.f.id));
  if (devs.size > 1) return `${devs.size} units · ${list.length} ch`;
  const f = list[0].f;
  return `ch ${list.map((c) => c.ch + 1).join(', ')} · ${list.map((c) => chanAddress(f, c.ch)).join(', ')}`;
}
