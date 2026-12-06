import { applyEffect, cellsOf, cycleAt, defaultMasters, fxCategory, fxLayer, phaseOf } from './effects';
import { onTick } from './frames';
import { aimAt } from './geometry';
import { caps, emitsLight, fixtureRoles } from './roles';
import { fadesBetween } from './fadeKinds';
import { channelUse, isFiring, isHybrid, sfxConfig } from './sfx';
import { HouseEngine } from './house';
import { applyOut, applyPark } from './chanOut';
import { shutterAt, shutterLevel } from './shutter';
import type { BuskMasters, Effect, Fixture, Programmer, Role, ShowState, Tempo, TrackMusic } from './types';

/** The nearest way round to a whole beat: -0.5..0.5. */
const nearBeat = (x: number) => ((((x % 1) + 1.5) % 1) - 0.5);
/** How quickly the show's beat count gets back in step after a correction (seconds). */
const BEAT_EASE = 0.35;
/** A BPM effect's reference BPM is final once it has had this many seconds of music at that BPM. */
const FX_SETTLE = 2;
/** The most a BPM effect's speed is trimmed to stay on the track's beat (6%), and how gently (seconds). */
const FX_TRIM = 0.06, FX_LOCK = 0.5;
/** Getting onto the beat in the first place (an effect started just off it, or held back by a timeline effects event) may take up to 25% of its speed: about a second. */
const FX_FIND = 0.25;

const fadeRoles = new Set<Role>(['intensity', 'intensityFine', 'red', 'green', 'blue', 'white', 'amber', 'uv', 'lime', 'cyan', 'magenta', 'yellow', 'cto', 'pan', 'panFine', 'tilt', 'tiltFine', 'zoom', 'focus', 'iris', 'frost']);
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));

export function baseValues(f: Fixture, prog: Programmer): number[] {
  const saved = prog.levels[f.id];
  if (saved && saved.length === f.channels) return saved;
  return f.homeValues?.length === f.channels ? f.homeValues : Array(f.channels).fill(0);
}

/**
 * The virtual dimmer of a light with no dimmer channel (RGB, RGBW…): 0..1, scaling its colour channels.
 * A light the programmer hasn't touched is at home, so it's out; one with levels but no virtual dimmer saved
 * (looks and cues from before it existed) is at full, as it always was.
 */
export function vdimOf(f: Fixture, p: Programmer): number {
  return p.vdim[f.id] ?? (p.levels[f.id] ? 1 : 0);
}

/** A fade: `duration` is the up time; rising and falling values can have their own times and delays (split fades). */
type Fade = { from: Programmer; to: Programmer; start: number; duration: number; down: number; delayUp: number; delayDown: number; done: (p: Programmer) => void;
  /** Own times (ms) for colour, position and beam; intensity (and anything else) keeps the up / down times. */
  attr: Partial<Record<AttrGroup, number>>;
  /** Each light's own extra delay (ms), so lights come in one after another. */
  lightDelay: Map<number, number>;
  /** When the whole fade has finished (ms from start). */
  end: number;
  /**
   * The channels this fade moves, light by light (true = this fade has it), and whether it has the light's virtual
   * dimmer. A fade only takes the channels it actually changes; anything another fade is still moving keeps going on
   * its own timing. A newer fade that changes a channel takes it over from the older one.
   */
  own: Map<number, { ch: boolean[]; vdim: boolean; moving: boolean }>;
};
/**
 * A fade's timing. `down` / `delayUp` / `delayDown`: falling values can have their own time and delays.
 * `attr`: seconds for colour, position and beam on their own (they start after `delayUp`).
 * `spread`: seconds from the first light to the last, in the order of `order`, added to each light's delays.
 */
export type FadeSplit = { down?: number; delayUp?: number; delayDown?: number; attr?: Partial<Record<AttrGroup, number>>; spread?: number; order?: number[] };
export type AttrGroup = 'color' | 'position' | 'beam';
const groupOfRole: Partial<Record<Role, AttrGroup>> = {
  red: 'color', green: 'color', blue: 'color', white: 'color', amber: 'color', uv: 'color', lime: 'color', cyan: 'color', magenta: 'color', yellow: 'color', cto: 'color', colorWheel: 'color',
  pan: 'position', panFine: 'position', tilt: 'position', tiltFine: 'position', speed: 'position',
  zoom: 'beam', focus: 'beam', iris: 'beam', frost: 'beam', prism: 'beam', gobo: 'beam', goboRotation: 'beam', spin: 'beam', blade: 'beam', bladeAngle: 'beam',
};
/** Which timing group each channel of a fixture follows ('fine' channels go with the channel before). */
export function channelGroups(roles: Role[]): (AttrGroup | null)[] {
  const out: (AttrGroup | null)[] = [];
  roles.forEach((r, i) => out.push(r === 'fine' ? (out[i - 1] ?? null) : groupOfRole[r] ?? null));
  return out;
}
/** How long a fade with this timing takes, in seconds (delays and the light-by-light spread included). */
export function fadeLength(duration: number, split: FadeSplit = {}): number {
  const down = split.down ?? duration, dUp = split.delayUp ?? 0, dDown = split.delayDown ?? 0;
  const attrs = Object.values(split.attr || {}).filter((x): x is number => x != null).map((t) => dUp + t);
  return Math.max(dUp + duration, dDown + down, ...attrs) + (split.spread || 0);
}

/**
 * Turns the programmer (raw values per fixture) into what actually leaves the computer:
 * effects → group masters / flash → grand master / blackout → universe frames.
 */
/** Strobe buttons: flashes a second if none is chosen, and the range on offer. (The lights are sent 40 updates a second, so much past 12 the flashes stop being even.) */
export const STROBE_HZ = 10, STROBE_MIN_HZ = 1, STROBE_MAX_HZ = 12;
/** The longest a strobe's flash stays lit (ms): slow strobes are short flashes with dark between them, not half-and-half. */
const STROBE_LIT_MS = 75;

/** An override layer: for each light, its channel → value; and the level of a light with no dimmer channel. */
export type OverrideLayer = { ch: Map<number, Map<number, number>>; vdim: Map<number, number> };

export class Engine {
  show!: ShowState;
  prog: Programmer = { levels: {}, vdim: {} };
  effects: Effect[] = [];
  tempo: Tempo = { bpm: 120, anchor: 0 };
  sfxArmed = false;
  sfxArmedIds = new Set<number>();
  firing = new Set<number>();
  blackout = false;
  /** Move in black: the lights set up in the dark for a cue coming up (their numbers show red until they come on). */
  mibReady = new Set<number>();
  /** Blackout fades the lights out (and back in) over this many seconds. */
  blackoutFade = 2;
  /** The usual blackout fade; a timeline blackout can use its own fade in / out for a moment. */
  readonly blackoutFadeDefault = 2;
  private blackoutFadeTimer: ReturnType<typeof setTimeout> | null = null;
  /** Blackout on or off over `seconds` (the usual fade if not given). */
  setBlackoutFade(seconds?: number) {
    if (this.blackoutFadeTimer) clearTimeout(this.blackoutFadeTimer);
    this.blackoutFade = seconds ?? this.blackoutFadeDefault;
    if (seconds != null) this.blackoutFadeTimer = setTimeout(() => { this.blackoutFade = this.blackoutFadeDefault; }, seconds * 1000 + 200);
  }
  /** How much of the running effects shows (1 = all, 0 = stopped): a timeline Stop effects fades it. */
  fxAmount = 1;
  private fxTarget = 1;
  private fxRate = Infinity;
  /**
   * How fast the running effects go (1 = as set, 0 = paused, 0.5 = half speed, 2 = double): a timeline effects event.
   * The effects run on their own clock that falls behind (or runs ahead of) real time, so pausing freezes them in place.
   */
  fxSpeed = 1;
  private fxSpeedTarget = 1;
  private fxSpeedRate = Infinity;
  private fxOffset = 0;
  /**
   * What the playing track's music is doing at the playhead (from the player, every frame; not saved). Null when no
   * track is setting the tempo.
   */
  music: TrackMusic | null = null;
  /**
   * The show's beat count as the effects see it. It runs at the tempo and is eased onto the tempo's own count, so a
   * correction (a playing track re-setting the tempo, a tap, the microphone) changes speed for a moment instead of
   * making anything jump. Only a real jump in the music — play, a skip, the music coming back in — goes straight there.
   */
  private beat: number | null = null;
  private beatSeenAt = 0;
  private jump: { anchor: number; at: number } | null = null;
  private fxRestartDue = false;
  /** The tempo with this anchor is a real jump in the music (play, a skip): the count goes straight to it. */
  tempoJump(anchor: number) { this.jump = { anchor, at: performance.now() }; }
  /** The piece's place has jumped (a skip): the BPM effects start again from there. */
  fxRestart() { this.fxRestartDue = true; }
  private smoothBeat(now: number, secs: number): number {
    // The tempo's anchor is on the computer's clock; this engine's clock stands still while the show is paused.
    const target = ((now + this.pausedTotal - this.tempo.anchor) / 60000) * this.tempo.bpm;
    // A jump lands when its tempo arrives (it comes through the show's state, a moment after it was set).
    const landed = !!this.jump && (this.jump.anchor === this.tempo.anchor || performance.now() - this.jump.at > 300);
    if (landed) this.jump = null;
    if (this.beat == null || !Number.isFinite(this.beat) || (landed && Math.abs(target - this.beat) > 0.25)) this.beat = target;
    else { this.beat += secs * (this.tempo.bpm / 60); this.beat += nearBeat(target - this.beat) * (1 - Math.exp(-secs / BEAT_EASE)); }
    if (this.fxRestartDue && !this.jump) { this.fxRestartDue = false; this.fxBeat.clear(); }
    return this.beat;
  }
  /**
   * Each BPM cue effect's own clock, in beats. An effect takes the BPM of the music it starts in — the tempo section the
   * playing track is in — as its reference, and keeps it for as long as it runs. (The reference is final once the effect
   * has had FX_SETTLE seconds of that music, so a cue a moment ahead of a new number takes the new number's BPM.) While
   * the track is at that BPM the effect is held on the track's beat by trimming its speed a few percent at most — never
   * a jump. Where the BPM stops, or is anything else, it carries on at its own speed. With no track setting the tempo
   * it runs with the show tempo (tap, typed, the microphone).
   */
  private fxBeat = new Map<number, { c: number; ref: number | null; held: number; set: boolean; owe: number }>();
  private fxWasNormal = true;
  private runFxClocks(now: number, secs: number, beat: number) {
    const m = this.music, mBpm = m ? m.bpm : null;
    // The track's own count right now, carried on from the player's last look at it.
    const track = m && mBpm != null ? m.count + ((now + this.pausedTotal - m.at) / 60000) * m.live : null;
    // (A timeline effects event — pause, slow, fast — holds the effects off their speed; `back` is the frame it ends.)
    const normal = this.fxSpeed === 1 && this.fxSpeedTarget === 1, back = normal && !this.fxWasNormal;
    this.fxWasNormal = normal;
    const within = (x: number, most: number) => Math.max(-most, Math.min(most, x));
    const seen = new Set<number>();
    for (const fx of this.fxLeaving.length ? [...this.effects, ...this.fxLeaving] : this.effects) {
      if (!fx.beats) continue;
      seen.add(fx.id);
      let s = this.fxBeat.get(fx.id);
      // A new effect starts on the count as it is right now (the track's, if it has one here).
      const fresh = !s;
      if (!s) { s = { c: track ?? beat, ref: null, held: 0, set: false, owe: 0 }; this.fxBeat.set(fx.id, s); }
      if (!s.set) {
        if (mBpm != null) {
          // The music it is in gives it its BPM; what it is off that music's beat by, it makes up promptly (`owe`).
          if (s.ref !== mBpm) { s.ref = mBpm; s.held = 0; s.owe = fresh || track == null ? 0 : nearBeat(track - s.c); }
          s.held += secs; if (s.held >= FX_SETTLE) s.set = true;
        } else if (!m) { s.ref = null; s.held = 0; s.owe = 0; }
      }
      if (fresh) continue;
      if (s.ref == null) {
        // No music to take a BPM from yet: with the show tempo, eased onto its beat.
        s.c += secs * (this.tempo.bpm / 60) * this.fxSpeed;
        if (normal) s.c += nearBeat(beat - s.c) * (1 - Math.exp(-secs / BEAT_EASE));
        continue;
      }
      const rate = s.ref / 60;
      s.c += secs * rate * this.fxSpeed;
      // Only while the track is at this effect's BPM is it kept on the track's beat; otherwise nothing touches it.
      if (!normal || track == null || mBpm !== s.ref) { s.owe = 0; continue; }
      if (back) s.owe = nearBeat(track - s.c);
      if (s.owe) { const pay = within(s.owe, FX_FIND * rate * secs); s.c += pay; s.owe = Math.abs(s.owe - pay) < 1e-6 ? 0 : s.owe - pay; }
      else s.c += within(nearBeat(track - s.c) * (1 - Math.exp(-secs / FX_LOCK)), FX_TRIM * rate * secs);
    }
    for (const id of this.fxBeat.keys()) if (!seen.has(id)) this.fxBeat.delete(id);
  }
  /** Take the effects' speed to `target` over `seconds`. */
  setFxSpeed(target: number, seconds = 0) { this.fxSpeedTarget = target; this.fxSpeedRate = seconds > 0 ? Math.abs(target - this.fxSpeed) / seconds : Infinity; if (seconds <= 0) this.fxSpeed = target; }
  /** Fade the running effects to `target` (0 = stopped, 1 = back) over `seconds`. */
  /**
   * Effects fade in and out like the lights: when a cue brings an effect in it grows from nothing over the cue's fade,
   * and one it takes away shrinks to nothing over that fade (still running) before it stops. Hand changes use a short
   * fade. Set `fxFadeNext` just before changing the effects; it's used once.
   */
  fxFadeNext: number | null = null;
  /**
   * Effects held still where they are (the end of a piece): each effect's clock stops on the next frame, so the lights
   * fade out as they are instead of chasing on while they fade. Let go as soon as the effects are changed.
   */
  fxHeld: Map<number, number> | null = null;

  /**
   * Override layers (a look on a MIDI fader, or chosen channels of some lights on a button): mixed over whatever is
   * running, `amount` of the way (0 = not there, 1 = fully theirs). Masters, flashes and blackout still apply on top.
   * Taken away, the lights are exactly what the show has for them again — nothing is written into the programmer.
   */
  private layers = new Map<string, OverrideLayer & { amount: number; target: number; secs: number }>();
  /** Put a layer in (or change how far in it is): `target` 0…1, reached over `secs` (0 = at once). */
  override(key: string, layer: OverrideLayer | null, target: number, secs = 0) {
    const t = Math.max(0, Math.min(1, target));
    const was = this.layers.get(key);
    if (!was && (!layer || t <= 0)) return;
    const data = layer || was!;
    this.layers.set(key, { ch: data.ch, vdim: data.vdim, amount: was?.amount ?? 0, target: t, secs: Math.max(0, secs) });
  }
  /** How far in a layer is going (its target), 0 when it isn't there. */
  overrideTarget(key: string) { return this.layers.get(key)?.target ?? 0; }
  /** Every layer out at once (Panic). */
  overrideClear() { this.layers.clear(); }
  private fxWeight = new Map<number, { w: number; rate: number; target: number }>();
  private fxLeaving: Effect[] = [];
  private fxSeen: Effect[] | null = null;
  private fxFadeEffects(dt: number) {
    if (this.fxSeen !== this.effects) {
      this.fxHeld = null;
      const secs = this.fxFadeNext ?? 0.5; this.fxFadeNext = null;
      const now = new Map(this.effects.map((e) => [e.id, e])), before = this.fxSeen || [];
      const rate = (secs > 0 ? 1 / secs : Infinity);
      for (const e of this.effects) {
        const w = this.fxWeight.get(e.id);
        if (!w) this.fxWeight.set(e.id, { w: this.fxSeen == null || rate === Infinity ? 1 : 0, rate, target: 1 });
        else if (w.target !== 1) { w.target = 1; w.rate = rate; }
        this.fxLeaving = this.fxLeaving.filter((x) => x.id !== e.id);
      }
      for (const e of before) if (!now.has(e.id) && !this.fxLeaving.some((x) => x.id === e.id)) {
        const w = this.fxWeight.get(e.id);
        if (rate === Infinity || !w) { this.fxWeight.delete(e.id); continue; }
        w.target = 0; w.rate = rate; this.fxLeaving.push(e);
      }
      this.fxSeen = this.effects;
    }
    for (const [id, w] of this.fxWeight) {
      if (w.w === w.target) continue;
      const st = w.rate * dt;
      w.w = w.target > w.w ? Math.min(w.target, w.w + st) : Math.max(w.target, w.w - st);
      if (w.w <= 0 && w.target === 0) { this.fxWeight.delete(id); this.fxLeaving = this.fxLeaving.filter((x) => x.id !== id); }
    }
  }
  fadeFx(target: number, seconds: number) { this.fxTarget = target; this.fxRate = seconds > 0 ? Math.abs(target - this.fxAmount) / seconds : Infinity; if (seconds <= 0) this.fxAmount = target; }
  /** 1 = lights up, 0 = fully blacked out. */
  blackoutLevel = 1;
  private lastLevelAt = 0;
  // Flash: lights held at full while a flash button is down, then let back to the level the show has — at once, or
  // fading down over the flash's own "fade out" time. A flash never writes anything into the cues or the programmer.
  /** Groups whose flash button is down (the APC lights their pads). */
  flashGroups = new Set<number>();
  /** Groups on their way back from a flash: how much of it is left (1 → 0), and how long the whole way back takes. */
  private flashGroupBack = new Map<number, { left: number; secs: number }>();
  /** Flash buttons on lights of their own (a button on a light's dimmer) that are down: whose flash it is → its lights. */
  private flashHeld = new Map<string, number[]>();
  /** Single lights on their way back from such a flash. */
  private flashBack = new Map<number, { left: number; secs: number }>();
  /** A group's flash button went down (`on`) or was let go — then the group comes back over `fadeOut` seconds (0 = at once). */
  flashGroup(id: number, on: boolean, fadeOut = 0) {
    if (on) { this.flashGroups.add(id); this.flashGroupBack.delete(id); return; }
    if (this.flashGroups.delete(id) && fadeOut > 0) this.flashGroupBack.set(id, { left: 1, secs: fadeOut });
  }
  /** The same for a set of lights (`key` says whose flash it is, so the right ones are let go). */
  flashLights(key: string, fixtureIds: number[], on: boolean, fadeOut = 0) {
    if (on) { this.flashHeld.set(key, fixtureIds); return; }
    const held = this.flashHeld.get(key); this.flashHeld.delete(key);
    if (held && fadeOut > 0) for (const id of held) this.flashBack.set(id, { left: 1, secs: fadeOut });
  }
  // Strobe buttons: while one is down its lights flash between full and dark, all together, so many times a second.
  // Let go, they are straight back on the level the show has. Like a flash, nothing is written into the show.
  private strobes = new Map<string, { ids: number[]; hz: number }>();
  /** A strobe button went down (`on`) or was let go. `key` says whose it is; `hz` is flashes a second. */
  strobeLights(key: string, fixtureIds: number[], on: boolean, hz = STROBE_HZ) {
    if (on) this.strobes.set(key, { ids: fixtureIds, hz: Math.max(STROBE_MIN_HZ, Math.min(STROBE_MAX_HZ, hz || STROBE_HZ)) }); else this.strobes.delete(key);
  }
  /** Let go of every flash and strobe at once (Panic and Clear do: a button whose release never arrived — its controller unplugged mid-press — must not leave lights stuck at full). */
  flashClear() { this.flashGroups.clear(); this.flashGroupBack.clear(); this.flashHeld.clear(); this.flashBack.clear(); this.strobes.clear(); }
  /** Is this light being strobed right now? */
  strobing(fixtureId: number) { for (const st of this.strobes.values()) if (st.ids.includes(fixtureId)) return true; return false; }
  /** Is anything being flashed or strobed, or still on its way back from a flash? */
  get flashing() { return this.flashGroups.size > 0 || this.flashHeld.size > 0 || this.flashGroupBack.size > 0 || this.flashBack.size > 0 || this.strobes.size > 0; }
  /** Fades running now, oldest first (each owns the channels it's moving). */
  fades: Fade[] = [];
  /** Show time: stands still while the show is paused (fades and effects hold where they are). */
  private pausedAt: number | null = null;
  private pausedTotal = 0;
  clock() { return this.pausedAt ?? performance.now() - this.pausedTotal; }
  freeze() { if (this.pausedAt == null) this.pausedAt = this.clock(); }
  thaw() { if (this.pausedAt != null) { this.pausedTotal = performance.now() - this.pausedAt; this.pausedAt = null; } }
  get frozen() { return this.pausedAt != null; }
  readonly output = new Map<number, number[]>();
  /** Video mapping: target values for each mapped light's colour channels, and the picture's brightness there (0..1). */
  readonly videoColour = new Map<number, { ch: [number, number][]; lum: number }>();
  private lastCompute = 0;
  private timer: (() => void) | null = null;
  private lastTick = 0;
  private inFlight = false;
  private lastSent = '';
  private lastSentAt = 0;
  private retryAt = 0;
  online = false;
  private legacyBridge = false;
  /** Running totals for the Network screen. */
  /** Follow spots: where each tracked mover should point right now (overrides its pan / tilt). */
  readonly follow = new Map<number, { x: number; y: number; z: number }>();
  /** Special effects held on right now (smoke while a button is held, or a timeline event): device → level 0..1. Never latches. */
  readonly sfxHold = new Map<number, number>();
  /** House lights: zone fades and output (written after the fixtures, before pyro is final). */
  readonly house = new HouseEngine();
  /**
   * Timed channel output from the timeline (and pulse buttons): device → channel → value and when it ends
   * (performance.now ms). Timed here in the engine so a pulse always ends on time, whatever the screen is doing.
   * Pyro channels still only go out while the system and that device are armed.
   */
  readonly sfxTimed = new Map<number, Map<number, { value: number; until: number }>>();
  /** Pyro channels held on by hand (a circuit's FIRE button): device → channels. */
  readonly firingCh = new Map<number, Set<number>>();
  /** Run one channel of a Pyro & SFX device at `value` (0–255) for `ms`. */
  sfxPulse(id: number, ch: number, value: number, ms: number) {
    if (!this.sfxTimed.has(id)) this.sfxTimed.set(id, new Map());
    const m = this.sfxTimed.get(id)!, until = this.clock() + Math.max(40, ms), cur = m.get(ch);
    m.set(ch, { value: Math.max(cur && cur.until > this.clock() ? cur.value : 0, value), until: Math.max(until, cur?.until ?? 0) });
  }
  /** Stop every timed pyro output at once (SAFE, disarm, blackout). */
  sfxStopPyro() {
    for (const id of [...this.sfxTimed.keys()]) { const f = this.show?.fixtures.find((x) => x.id === id); if (!f || isFiring(sfxConfig(f).type)) this.sfxTimed.delete(id); }
    this.firingCh.clear();
  }
  /**
   * Busking: its own programmer and effects. buskLevel crossfades every light from the cues (0) to the busk (1);
   * it moves toward buskTarget over buskFade seconds — or sits where the fader is while it's being dragged.
   */
  buskProg: Programmer = { levels: {}, vdim: {} };
  buskEffects: Effect[] = [];
  buskTarget = 0; buskLevel = 0; buskFade = 2; buskManual = false;
  /** Busk masters (fx amount, size, spread, speed, dimmer, layer levels). */
  buskMasters: BuskMasters = defaultMasters();
  /** Each busk effect's own clock, so the Speed master changes speed without the lights jumping. */
  private fxClock = new Map<number, number>();
  /** Lights taken by busking one at a time (touched on the Busk page): they leave the cues while the rest stay. */
  buskOwn = new Set<number>();
  /** False on an edit-only backup Mac (from its signed licence): nothing goes out to the lights. */
  outputAllowed = true;
  private buskOwnLevel = new Map<number, number>();
  /** Where each follow light is actually aiming (smoothed, and led ahead of a moving dancer). */
  private followAim = new Map<number, { x: number; y: number; z: number; vx: number; vz: number; px: number; pz: number; t: number }>();
  /**
   * Smooth a follow light's target: `smooth` 0..1 (0 = straight onto them, 1 = a slow, gentle glide), `lead` in
   * seconds (aim that far ahead of a dancer who's moving, to make up for the motors taking time to get there).
   */
  private aimFor(id: number, tgt: { x: number; y: number; z: number }, now: number, smooth: number, lead: number) {
    let a = this.followAim.get(id);
    if (!a) { a = { ...tgt, vx: 0, vz: 0, px: tgt.x, pz: tgt.z, t: now }; this.followAim.set(id, a); }
    const dt = Math.max(0.001, Math.min(0.2, (now - a.t) / 1000)); a.t = now;
    // Their speed (smoothed over about a third of a second).
    const kv = 1 - Math.exp(-dt / 0.3);
    a.vx += ((tgt.x - a.px) / dt - a.vx) * kv; a.vz += ((tgt.z - a.pz) / dt - a.vz) * kv; a.px = tgt.x; a.pz = tgt.z;
    const sp = Math.hypot(a.vx, a.vz), lk = sp > 0.3 ? lead * Math.min(1, (sp - 0.3) / 0.7) : 0;
    const gx = tgt.x + a.vx * lk, gz = tgt.z + a.vz * lk;
    const tau = smooth * smooth * 1.6, k = tau > 0.005 ? 1 - Math.exp(-dt / tau) : 1;
    a.x += (gx - a.x) * k; a.y += (tgt.y - a.y) * k; a.z += (gz - a.z) * k;
    return { x: a.x, y: a.y, z: a.z };
  }
  readonly stats = { sent: 0, unchanged: 0, errors: 0, lastMs: 0, lastAt: 0 };

  /**
   * Fade to `target` over `duration` (with its split timing). Only the channels it changes are taken: a light that's
   * still moving in another fade (a cue that hasn't finished, move in black) keeps its own timing unless this one sends
   * it somewhere else — and then it carries on from where it is without stopping first. `exclusive` (a jump, Stop,
   * a fresh start) stops every other fade and makes the stage exactly `target`.
   */
  startFade(target: Programmer, duration: number, done: (p: Programmer) => void, split: FadeSplit = {}, exclusive = false) {
    // Start from wherever the lights are right now, even part-way through other fades.
    const from = this.current();
    const down = split.down ?? duration, dUp = split.delayUp ?? 0, dDown = split.delayDown ?? 0;
    const end = fadeLength(duration, split);
    if (exclusive) this.fades = [];
    if (exclusive && end <= 0) { this.prog = target; done(target); return; }
    // Where each light is heading now: its running fades' targets, or where it is.
    const dest = (f: Fixture): { v: number[]; vd: number } => {
      const v = [...baseValues(f, from)]; let vd = vdimOf(f, from);
      for (const fd of this.fades) { const o = fd.own.get(f.id); if (!o) continue; const b = baseValues(f, fd.to); o.ch.forEach((on, i) => { if (on) v[i] = b[i]; }); if (o.vdim) vd = vdimOf(f, fd.to); }
      return { v, vd };
    };
    const own: Fade['own'] = new Map();
    for (const f of this.show?.fixtures || []) {
      const a = baseValues(f, from), b = baseValues(f, target);
      const d = exclusive ? { v: [...a], vd: vdimOf(f, from) } : dest(f);
      const c = caps(f);
      // A channel is this fade's if it sends it somewhere new: not where it is, and not where it's already going.
      const ch = b.map((x, i) => x !== a[i] && x !== d.v[i]);
      // 16-bit pairs move as one.
      for (const [hi, lo] of [[c.pan, c.panFine], [c.tilt, c.tiltFine], ...c.intensity.map((k, n) => [k, c.intensityFine[n] ?? -1] as [number, number])]) {
        if (hi < 0 || lo == null || lo < 0) continue;
        if (ch[hi] || ch[lo]) { const go = b[hi] !== d.v[hi] || b[lo] !== d.v[lo]; ch[hi] = go; ch[lo] = go; }
      }
      const vb = vdimOf(f, target), va = vdimOf(f, from);
      const vdim = vb !== va && vb !== d.vd;
      if (!ch.some(Boolean) && !vdim) continue;
      const moving = this.fades.some((fd) => { const o = fd.own.get(f.id); return !!o && ((o.vdim && vdim) || o.ch.some((on, i) => on && ch[i])); });
      own.set(f.id, { ch, vdim, moving });
    }
    // Older fades give up what this one takes (and a fade with nothing left to move is finished).
    for (const fd of this.fades) for (const [id, o] of own) {
      const p = fd.own.get(id); if (!p) continue;
      o.ch.forEach((on, i) => { if (on) p.ch[i] = false; }); if (o.vdim) p.vdim = false;
      if (!p.ch.some(Boolean) && !p.vdim) fd.own.delete(id);
    }
    for (const fd of this.fades.filter((x) => x.own.size === 0)) { this.fades = this.fades.filter((x) => x !== fd); fd.done(this.prog); }
    if (end <= 0 || !own.size) {
      // A snap (or nothing new to move): what it changes goes in place now.
      this.settle(target, own);
      done(this.prog);
      return;
    }
    const attr: Partial<Record<AttrGroup, number>> = {};
    for (const [k, v] of Object.entries(split.attr || {})) if (v != null) attr[k as AttrGroup] = Math.max(0, v) * 1000;
    const lightDelay = new Map<number, number>(), order = split.order || [], spread = (split.spread || 0) * 1000;
    if (spread > 0 && order.length > 1) order.forEach((id, i) => lightDelay.set(id, (i / (order.length - 1)) * spread));
    this.fades.push({ from: { levels: { ...from.levels }, vdim: { ...from.vdim } }, to: target, start: this.clock(), duration: duration * 1000, down: down * 1000, delayUp: dUp * 1000, delayDown: dDown * 1000, done, attr, lightDelay, end: end * 1000, own });
  }
  /** Put a fade's channels at their end values in the settled programmer (and its palette references with them). */
  private settle(to: Programmer, own: Fade['own']) {
    if (!own.size) return;
    const levels = { ...this.prog.levels }, vdim = { ...this.prog.vdim }, refs = { ...(this.prog.refs || {}) };
    for (const f of this.show?.fixtures || []) {
      const o = own.get(f.id); if (!o) continue;
      const cur = [...baseValues(f, this.prog)], b = baseValues(f, to);
      // A light new to the programmer keeps its dimmer as it was (virtual dimmers count lights in the programmer as on).
      if (!this.prog.levels[f.id] && this.prog.vdim[f.id] == null) vdim[f.id] = vdimOf(f, this.prog);
      o.ch.forEach((on, i) => { if (on) cur[i] = b[i]; });
      levels[f.id] = cur;
      if (o.vdim) vdim[f.id] = vdimOf(f, to);
      if (to.refs?.[f.id]) refs[f.id] = to.refs[f.id]; else delete refs[f.id];
    }
    this.prog = { levels, vdim, refs };
  }
  /** The programmer as it is at this instant, including any fades in progress. */
  current(): Programmer { return this.programmerAt(this.clock()); }
  /**
   * Main + Backup: a fade that has only just started here really started `ms` ago on the on-air Mac — move its start
   * back so both Macs are at the same point of it.
   */
  backdate(ms: number) { if (ms <= 0) return; const now = this.clock(); for (const f of this.fades) if (now - f.start < 80) f.start -= ms; }
  /** Stop every fade (a hand change takes over; the lights go to the programmer). */
  cancelFade() { this.fades = []; }
  /** Is anything fading right now? */
  get fading() { return this.fades.length > 0; }

  private programmerAt(now: number): Programmer {
    if (!this.fades.length) return this.prog;
    // Fades that have finished: their channels settle where they were going, and whoever started them hears.
    for (const fade of [...this.fades]) {
      if (now - fade.start < fade.end) continue;
      this.fades = this.fades.filter((x) => x !== fade);
      this.settle(fade.to, fade.own);
      fade.done(this.prog);
    }
    if (!this.fades.length) return this.prog;
    const smooth = (k: number) => k * k * (3 - 2 * k), out = (k: number) => k * (2 - k);
    const levels: Record<number, number[]> = { ...this.prog.levels }, vdim: Record<number, number> = { ...this.prog.vdim };
    let refs = this.prog.refs;
    for (const fade of this.fades) {
      if (fade.to.refs) refs = { ...(refs || {}), ...fade.to.refs };
      const at0 = now - fade.start;
      for (const f of this.show.fixtures) {
        const o = fade.own.get(f.id); if (!o) continue;
        // A light that was already moving when this fade took it carries on at speed (no stop and start again).
        const shape = o.moving ? out : smooth;
        const prog = (t: number, len: number, delay: number) => { const k = len > 0 ? clamp((t - delay) / len) : t >= delay ? 1 : 0; return shape(k); };
        // This light's clock: held back by its place in the spread.
        const at = at0 - (fade.lightDelay.get(f.id) || 0);
        const eu = prog(at, fade.duration, fade.delayUp), ed = prog(at, fade.down, fade.delayDown);
        const a = baseValues(f, fade.from), b = baseValues(f, fade.to), roles = fixtureRoles(f), c = caps(f), groups = channelGroups(roles);
        const eg: Partial<Record<AttrGroup, number>> = {};
        for (const g of Object.keys(fade.attr) as AttrGroup[]) eg[g] = prog(at, fade.attr[g]!, fade.delayUp);
        // Colour / position / beam with their own time follow it; everything else rises on the up time and falls on the down.
        const easeAt = (i: number, x: number, y: number) => { const g = groups[i]; return g && eg[g] != null ? eg[g]! : y >= x ? eu : ed; };
        const ease = (x: number, y: number, i = -1) => (i >= 0 ? easeAt(i, x, y) : y >= x ? eu : ed);
        // Channels that jump (wheels, gobos) change once their part of the fade has started.
        const v = a.map((x, i) => (fadeRoles.has(roles[i]) || (x !== b[i] && fadesBetween(roles[i], f.ranges?.[i], x, b[i])) ? Math.round(x + (b[i] - x) * easeAt(i, x, b[i])) : x !== b[i] && (() => { const g = groups[i]; const len = g && fade.attr[g] != null ? fade.attr[g]! : fade.duration; return len > 0 ? at - fade.delayUp <= 0 : at < fade.delayUp; })() ? x : b[i]));
        // 16-bit pairs fade as one value so the fine channel doesn't wrap and make movers jitter.
        const pairs: [number, number][] = [[c.pan, c.panFine], [c.tilt, c.tiltFine], ...c.intensity.map((k, j) => [k, c.intensityFine[j] ?? -1] as [number, number])];
        for (const [hi, lo] of pairs) {
          if (hi < 0 || lo == null || lo < 0) continue;
          const from16 = a[hi] * 256 + a[lo], to16 = b[hi] * 256 + b[lo];
          const x = Math.round(from16 + (to16 - from16) * ease(from16, to16, hi));
          v[hi] = x >> 8; v[lo] = x & 255;
        }
        const cur = [...(levels[f.id] || baseValues(f, this.prog))];
        if (!levels[f.id] && vdim[f.id] == null) vdim[f.id] = vdimOf(f, this.prog);
        o.ch.forEach((on, i) => { if (on) cur[i] = v[i]; });
        levels[f.id] = cur;
        if (o.vdim) { const va = vdimOf(f, fade.from), vb = vdimOf(f, fade.to); vdim[f.id] = va + (vb - va) * ease(va, vb); }
      }
    }
    return { levels, vdim, refs };
  }

  /** Computes final per-fixture values (cached for ~8 ms) and returns DMX frames keyed by output universe. */
  compute(now = this.clock()): Map<number, Uint8Array> {
    const frames = new Map<number, Uint8Array>();
    const show = this.show;
    if (!show) return frames;
    if (now - this.lastCompute < 8 && this.output.size) return this.frames(frames);
    this.lastCompute = now;
    const dt = this.lastLevelAt ? Math.min(0.25, (now - this.lastLevelAt) / 1000) : 0;
    this.lastLevelAt = now;
    const want = this.blackout ? 0 : 1, step = this.blackoutFade > 0 ? dt / this.blackoutFade : 1;
    this.blackoutLevel = want > this.blackoutLevel ? Math.min(want, this.blackoutLevel + step) : Math.max(want, this.blackoutLevel - step);
    const prog = this.programmerAt(now);
    if (this.fxSpeed !== this.fxSpeedTarget) { const st = this.fxSpeedRate * dt; this.fxSpeed = this.fxSpeedTarget > this.fxSpeed ? Math.min(this.fxSpeedTarget, this.fxSpeed + st) : Math.max(this.fxSpeedTarget, this.fxSpeed - st); }
    this.fxOffset += dt * 1000 * (1 - this.fxSpeed);
    const fxNow = now - this.fxOffset;
    this.fxFadeEffects(dt);
    const secs = this.beatSeenAt ? Math.max(0, (now - this.beatSeenAt) / 1000) : 0; this.beatSeenAt = now;
    const beat = this.smoothBeat(now, secs);
    this.runFxClocks(now, secs, beat);
    if (this.fxAmount !== this.fxTarget) { const st = this.fxRate * dt; this.fxAmount = this.fxTarget > this.fxAmount ? Math.min(this.fxTarget, this.fxAmount + st) : Math.max(this.fxTarget, this.fxAmount - st); }
    if (!this.buskManual) { const bs = this.buskFade > 0 ? dt / this.buskFade : 1; this.buskLevel = this.buskTarget > this.buskLevel ? Math.min(this.buskTarget, this.buskLevel + bs) : Math.max(this.buskTarget, this.buskLevel - bs); }
    const busk = this.buskLevel;
    // Colour effects first, then position, then dimmer, so a dimmer chase sits on top of a colour fade.
    const order = { color: 0, position: 1, dimmer: 2 } as const;
    const M = this.buskMasters;
    /** A busk effect as the masters make it: size × fx × layer level, spread scaled; null when faded right out. */
    const mastered = (fx: Effect): Effect | null => {
      if (fx.off) return null;
      const L = M.layers[fxLayer(fx)], k = M.fx * (L && L.on ? L.level : 0);
      if (k <= 0.001) return null;
      return { ...fx, size: Math.min(fxCategory(fx) === 'position' ? 2 : 1, fx.size * M.size * k), spread: Math.min(1, fx.spread * M.spread) };
    };
    /** A busk effect's clock: runs at its rate × the Speed master; synced effects at 1× drift back onto the beat. */
    const buskClock = (fx: Effect) => {
      const target = cycleAt(fx, now, this.tempo, beat), rate = fx.beats ? this.tempo.bpm / 60 / fx.beats : fx.speed;
      let c = this.fxClock.get(fx.id);
      if (c == null || !Number.isFinite(c)) c = target;
      else {
        c += dt * rate * M.speed;
        if (fx.beats && Math.abs(M.speed - 1) < 0.01) { const d = ((((target - c) % 1) + 1.5) % 1) - 0.5; c += d * Math.min(1, dt * 3); }
      }
      this.fxClock.set(fx.id, c);
      return c;
    };
    const fxById = new Map(show.fixtures.map((f) => [f.id, f]));
    const fxMap = (list: Effect[], isBusk = false) => {
      const m = new Map<number, { fx: Effect; cycle: number; slots: number; i: number; pos: number; phase: number; cell?: number }[]>();
      for (const raw of [...list].sort((a, b) => order[fxCategory(a)] - order[fxCategory(b)])) {
        const k = isBusk ? 1 : this.fxAmount * (this.fxWeight.get(raw.id)?.w ?? 1);
        const fx = isBusk ? mastered(raw) : k < 1 ? (k <= 0.001 ? null : { ...raw, size: raw.size * k }) : raw;
        let base = isBusk ? buskClock(raw) : raw.beats ? (this.fxBeat.get(raw.id)?.c ?? beat) / raw.beats : cycleAt(raw, fxNow, this.tempo);
        if (!isBusk && this.fxHeld) { const h = this.fxHeld.get(raw.id); if (h == null) this.fxHeld.set(raw.id, base); else base = h; }
        if (!fx) continue;
        // Pixel bars: every cell is a step of its own, so the spread runs along the cells (all the reds together,
        // then the greens…) and across the bars, left to right. Pan / tilt and your own channel effects stay per light.
        const perCell = fxCategory(fx) !== 'position' && fx.attr !== 'channel';
        const counts = fx.fixtureIds.map((id) => { const f = fxById.get(id); return perCell && f ? cellsOf(f)?.cells.length || 1 : 1; });
        const n = counts.reduce((a, b) => a + b, 0);
        let slot = 0;
        fx.fixtureIds.forEach((id, k) => {
          if (!m.has(id)) m.set(id, []);
          for (let c = 0; c < counts[k]; c++, slot++) {
            const { phase, slots, pos } = phaseOf(fx, slot, n);
            m.get(id)!.push({ fx, cycle: base - phase, slots, i: slot, pos, phase, ...(counts[k] > 1 ? { cell: c } : {}) });
          }
        });
      }
      return m;
    };
    if (this.fxClock.size > this.buskEffects.length + 32) { const keep = new Set(this.buskEffects.map((e) => e.id)); for (const id of this.fxClock.keys()) if (!keep.has(id)) this.fxClock.delete(id); }
    const fxByFixture = fxMap(busk < 1 ? (this.fxLeaving.length ? [...this.effects, ...this.fxLeaving] : this.effects) : []);
    // Lights taken one at a time fade over to the busk in 0.4 s (and back when released).
    const ownStep = dt / 0.4;
    for (const [id, w] of this.buskOwnLevel) if (!this.buskOwn.has(id)) { const n = w - ownStep; if (n <= 0) this.buskOwnLevel.delete(id); else this.buskOwnLevel.set(id, n); }
    for (const id of this.buskOwn) this.buskOwnLevel.set(id, Math.min(1, (this.buskOwnLevel.get(id) ?? 0) + ownStep));
    const buskFx = busk > 0 || this.buskOwnLevel.size ? fxMap(this.buskEffects, true) : null;
    /** A light's effects on its values: whole-light ones give an intensity multiplier; a pixel cell's dims just that cell's colours. */
    const runEffects = (f: Fixture, v: number[], list: { fx: Effect; cycle: number; slots: number; i: number; pos: number; phase: number; cell?: number }[] | undefined) => {
      let mult = 1;
      for (const e of list || []) {
        const ctx = { cycle: e.cycle, slots: e.slots, i: e.i, pos: e.pos, phase: e.phase };
        if (e.cell == null) { mult *= applyEffect(e.fx, { v, f, ...ctx }); continue; }
        const px = cellsOf(f); if (!px) continue;
        const idx = px.cells[e.cell], sub = idx.map((i) => v[i]);
        const k = applyEffect(e.fx, { v: sub, f: px.minis[e.cell], ...ctx });
        idx.forEach((ch, j) => (v[ch] = sub[j] * k));
      }
      return mult;
    };
    /** One side of the crossfade: the values with its effects, dimmer effects folded into the intensity. */
    const side = (f: Fixture, c: ReturnType<typeof caps>, p: Programmer, fx: typeof fxByFixture, dim = 1) => {
      const v = [...baseValues(f, p)];
      let m = dim;
      m *= runEffects(f, v, fx.get(f.id));
      if (c.intensity.length) c.intensity.forEach((i, k) => { const fi = c.intensityFine[k]; const raw = Math.round((v[i] * 256 + (fi != null ? v[fi] : 0)) * m); v[i] = raw >> 8; if (fi != null) v[fi] = raw & 255; });
      else { const d = vdimOf(f, p) * m; Object.values(c.color).flat().forEach((i) => (v[i] = v[i] * d)); }
      return v;
    };
    const groupsOf = new Map<number, number>();
    // Flash: how far each light is taken towards full — 1 while its flash button is down, then down to 0 over its fade out.
    for (const m of [this.flashGroupBack, this.flashBack]) for (const [id, b] of m) { b.left -= dt / b.secs; if (!(b.left > 0)) m.delete(id); }
    const flashAmt = new Map<number, number>();
    const flashUp = (id: number, a: number) => { if (a > (flashAmt.get(id) ?? 0)) flashAmt.set(id, a); };
    for (const g of show.groups) {
      const fl = this.flashGroups.has(g.id) ? 1 : this.flashGroupBack.get(g.id)?.left ?? 0;
      for (const id of g.fixtureIds) { groupsOf.set(id, (groupsOf.get(id) ?? 1) * g.master); if (fl > 0) flashUp(id, fl); }
    }
    for (const [id, b] of this.flashBack) flashUp(id, b.left);
    for (const ids of this.flashHeld.values()) for (const id of ids) flashUp(id, 1);
    // Strobe: each flash is the light at full for a moment (never longer than half the time between flashes), then dark.
    // The moment comes off the clock, so every light on the same speed flashes together.
    const strobeDark = new Set<number>();
    for (const st of this.strobes.values()) {
      const period = 1000 / st.hz, lit = now % period < Math.min(period / 2, STROBE_LIT_MS);
      for (const id of st.ids) { if (lit) flashUp(id, 1); else strobeDark.add(id); }
    }
    for (const [k, o] of this.layers) {
      if (o.amount !== o.target) { const st = o.secs > 0 ? dt / o.secs : 1; o.amount = o.target > o.amount ? Math.min(o.target, o.amount + st) : Math.max(o.target, o.amount - st); }
      if (o.amount <= 0 && o.target <= 0) this.layers.delete(k);
    }
    const layerList = [...this.layers.values()].filter((o) => o.amount > 0);
    this.output.clear();
    for (const f of show.fixtures) {
      if (f.kind === 'sfx') { this.output.set(f.id, this.sfxValues(f, prog)); continue; }
      const c = caps(f);
      let v: number[], mult = 1, folded = false;
      const bw = buskFx ? Math.max(busk, this.buskOwnLevel.get(f.id) ?? 0) : 0;
      if (buskFx && bw > 0) {
        // Busking: crossfade from the cues to the busk — the whole stage (Busk fader; lights not busked go dark),
        // or just the lights taken on the Busk page.
        const a = bw < 1 ? side(f, c, prog, fxByFixture) : null, b = side(f, c, this.buskProg, buskFx, M.dim);
        v = a ? b.map((x, i) => Math.round(a[i] * (1 - bw) + x * bw)) : b.map((x) => Math.round(x));
        folded = true;
      } else {
        v = [...baseValues(f, prog)];
        mult *= runEffects(f, v, fxByFixture.get(f.id));
      }
      // Video mapping: the Video fader mixes the picture's colour over the cue (colour channels only; the dimmer stays
      // the cue's, unless the video's brightness is followed too).
      const vmap = this.videoColour.get(f.id), vAmt = vmap ? Math.max(0, Math.min(1, show.videoMap?.amount ?? 0)) : 0;
      if (vmap && vAmt > 0) {
        for (const [i, val] of vmap.ch) if (i < v.length) v[i] = Math.round(v[i] + (val - v[i]) * vAmt);
        if (show.videoMap?.brightness) mult *= 1 - vAmt + vAmt * vmap.lum;
      }
      // Override layers: their channels mixed over what's running.
      if (layerList.length) for (const o of layerList) {
        const m = o.ch.get(f.id), vd = o.vdim.get(f.id); if (!m && vd == null) continue;
        const a = o.amount;
        if (!c.intensity.length && !folded) {
          // No dimmer channel: mix the colours as they come out (colour × virtual dimmer).
          const cur = vdimOf(f, prog), cols = Object.values(c.color).flat();
          for (const i of cols) { const now = v[i] * cur, want = (m?.get(i) ?? v[i]) * (vd ?? cur); v[i] = Math.round(now + (want - now) * a); }
          folded = true;
          if (m) for (const [i, val] of m) if (!cols.includes(i) && i < v.length) v[i] = Math.round(v[i] + (val - v[i]) * a);
          if (vd != null) mult += (1 - mult) * a;
          continue;
        }
        if (m) for (const [i, val] of m) if (i < v.length) v[i] = Math.round(v[i] + (val - v[i]) * a);
        // A layer with the dimmer takes the light over from its effects too.
        if (m && c.intensity.some((i) => m.has(i))) mult += (1 - mult) * a;
      }
      const raw = this.follow.get(f.id);
      const tgt = raw ? this.aimFor(f.id, raw, now, show.tracking?.lightSmooth ?? 0.3, show.tracking?.lightLead ?? 0.15) : null;
      if (!raw) this.followAim.delete(f.id);
      if (tgt && f.position && c.pan >= 0 && c.tilt >= 0) {
        const cur = (v[c.pan] * 256 + (c.panFine >= 0 ? v[c.panFine] : 0)) / 65535;
        const curT = (v[c.tilt] * 256 + (c.tiltFine >= 0 ? v[c.tiltFine] : 0)) / 65535;
        const a = aimAt(f, f.position, tgt, cur);
        // Tracking amount (a fader / MIDI): 0 leaves the light where it's programmed, 1 puts it fully on the dancer.
        const k = Math.max(0, Math.min(1, show.tracking?.lightAmount ?? 1));
        if (a && k > 0) {
          const P = Math.round((cur + (a.pan - cur) * k) * 65535), T = Math.round((curT + (a.tilt - curT) * k) * 65535);
          v[c.pan] = P >> 8; if (c.panFine >= 0) v[c.panFine] = P & 255;
          v[c.tilt] = T >> 8; if (c.tiltFine >= 0) v[c.tiltFine] = T & 255;
        }
      }
      // A light with its dimmer up but its shutter on a "closed" value would stay dark (no light until Highlight):
      // open the shutter. Strobe values are left alone.
      if (c.strobe.length && f.ranges && (!c.intensity.length || c.intensity.some((i) => v[i] > 0))) {
        for (const i of c.strobe) {
          const rs = f.ranges[i]; if (!rs) continue;
          if (rs.some((r) => r.t === 'closed' && v[i] >= r.d[0] && v[i] <= r.d[1])) { const open = rs.find((r) => r.t === 'open'); if (open) v[i] = Math.round((open.d[0] + open.d[1]) / 2); }
        }
      }
      // Smooth S-curve so the fade looks even to the eye.
      const bl = this.blackoutLevel, blk = bl * bl * (3 - 2 * bl);
      const master = (groupsOf.get(f.id) ?? 1) * show.grandMaster * mult * blk;
      // Flashed: the light is at full — only the grand master and a blackout still hold it back (not its group's fader,
      // not effects). Part-way back from a flash it is that far between full and the level the show has for it.
      const dark = strobeDark.has(f.id), fl = dark ? 0 : flashAmt.get(f.id) ?? 0, full = show.grandMaster * blk;
      if (c.intensity.length) {
        c.intensity.forEach((i, k) => {
          const fi = c.intensityFine[k];
          const raw = v[i] * 256 + (fi != null ? v[fi] : 0);
          let scaled = dark ? 0 : raw * master;
          if (fl > 0) scaled += ((fi != null ? 65535 : 65280) * full - scaled) * fl;
          scaled = Math.round(scaled);
          v[i] = scaled >> 8;
          if (fi != null) v[fi] = scaled & 255;
        });
      } else {
        const dim = (folded ? 1 : vdimOf(f, prog)) * master;
        const cols = Object.values(c.color).flat();
        // (A light with no dimmer of its own flashes in the colour it has — or in white, if it has none.)
        const white = fl > 0 && c.hasColor && !cols.some((i) => v[i] > 0);
        cols.forEach((i) => { const level = dark ? 0 : v[i] * dim; v[i] = Math.round(fl > 0 ? level + ((white ? 255 : v[i]) * full - level) * fl : level); });
      }
      if (isHybrid(f)) this.fogOverlay(f, prog, v);
      // Channel corrections (flip / limits / nudge) last: the light and the 3D view both get the corrected values.
      // Parked channels after everything else — cues, effects, masters, blackout and corrections never reach them.
      this.output.set(f.id, applyPark(f, f.out ? applyOut(f, v) : v));
    }
    this.house.compute(show.house, dt, show.grandMaster, this.blackoutLevel);
    return this.frames(frames);
  }

  /**
   * Pyro & SFX output. Firing devices send nothing unless the master and the device are armed;
   * the fire channel only goes high while you fire. Looks, effects and masters never reach them.
   * Atmosphere (haze, fog) passes its faders straight through, unaffected by masters or blackout.
   */
  private sfxValues(f: Fixture, prog: Programmer): number[] {
    const cfg = sfxConfig(f), now = this.clock();
    // Timed channels (timeline events, pulses) — the ones that have run out are dropped.
    const timed = this.sfxTimed.get(f.id);
    if (timed) { for (const [ch, t] of timed) if (t.until <= now) timed.delete(ch); if (!timed.size) this.sfxTimed.delete(f.id); }
    const usage = (i: number) => channelUse(f, i, cfg);
    if (!isFiring(cfg.type)) {
      const v = [...baseValues(f, prog)], hold = this.sfxHold.get(f.id);
      // Fixed channels (a hazer's fan) stay where they were set on the Pyro & SFX screen.
      for (let i = 0; i < v.length; i++) { const u = usage(i); if (u === 'fixed' && cfg.fixed?.[i] != null) v[i] = cfg.fixed[i]; if (u === 'off') v[i] = 0; }
      if (hold != null) for (let i = 0; i < v.length; i++) if (usage(i) === 'output' || (i === cfg.fireChannel && usage(i) !== 'fixed')) v[i] = Math.max(v[i] || 0, Math.round(hold * 255));
      if (timed) for (const [ch, t] of timed) if (ch < v.length) v[ch] = Math.max(v[ch] || 0, t.value);
      return v;
    }
    const v = Array(f.channels).fill(0);
    if (this.blackout || !this.sfxArmed || !this.sfxArmedIds.has(f.id)) return v;
    for (let i = 0; i < v.length; i++) {
      const u = usage(i);
      if (u === 'safety') v[i] = i === cfg.safetyChannel ? cfg.safetyValue : 255;
      else if (u === 'fixed' && cfg.fixed?.[i] != null) v[i] = cfg.fixed[i];
    }
    if (this.firing.has(f.id) && cfg.fireChannel < f.channels) v[cfg.fireChannel] = cfg.fireValue;
    for (const ch of this.firingCh.get(f.id) || []) if (ch < f.channels) v[ch] = ch === cfg.fireChannel ? cfg.fireValue : 255;
    if (timed) for (const [ch, t] of timed) if (ch < v.length && usage(ch) !== 'off') v[ch] = Math.max(v[ch], t.value);
    return v;
  }

  /**
   * A light with a smoke / haze output built in (a Chauvet Vesuvio): its LEDs go through masters, effects and blackout
   * like any light, but the fog channel runs as a special effect — its level, holds and the timeline, never dimmed.
   */
  private fogOverlay(f: Fixture, prog: Programmer, v: number[]) {
    const cfg = sfxConfig(f), now = this.clock(), base = baseValues(f, prog), hold = this.sfxHold.get(f.id);
    const timed = this.sfxTimed.get(f.id);
    if (timed) { for (const [ch, t] of timed) if (t.until <= now) timed.delete(ch); if (!timed.size) this.sfxTimed.delete(f.id); }
    for (let i = 0; i < v.length; i++) {
      const u = channelUse(f, i, cfg);
      if (u === 'light') continue;
      if (u === 'off') { v[i] = 0; continue; }
      if (u === 'fixed') { v[i] = cfg.fixed?.[i] ?? base[i] ?? 0; continue; }
      let x = base[i] || 0;
      if (hold != null) x = Math.max(x, Math.round(hold * 255));
      const t = timed?.get(i); if (t) x = Math.max(x, t.value);
      v[i] = x;
    }
  }

  private frames(frames: Map<number, Uint8Array>) {
    const show = this.show;
    const map = new Map(show.universes.map((u) => [u.id, u]));
    for (const u of show.universes) if (u.enabled) frames.set(u.output, new Uint8Array(512));
    for (const f of show.fixtures) {
      const u = map.get(f.universe);
      if (!u || !u.enabled) continue;
      const frame = frames.get(u.output)!;
      const v = this.output.get(f.id);
      if (!v) continue;
      for (let i = 0; i < v.length; i++) { const a = f.address - 1 + i; if (a >= 0 && a < 512) frame[a] = Math.max(0, Math.min(255, v[i] | 0)); }
    }
    this.house.write(show.house, show, frames);
    // Pyro is written last, so nothing (not even a clashing house channel) can lift or drop a fire channel.
    for (const f of show.fixtures) {
      if (f.kind !== 'sfx' || !isFiring(sfxConfig(f).type)) continue;
      const u = map.get(f.universe); if (!u || !u.enabled) continue;
      const frame = frames.get(u.output)!, v = this.output.get(f.id); if (!v) continue;
      for (let i = 0; i < v.length; i++) { const a = f.address - 1 + i; if (a >= 0 && a < 512) frame[a] = Math.max(0, Math.min(255, v[i] | 0)); }
    }
    // The master pyro safety channel: high only while pyro is armed (and not in blackout), zero the rest of the time.
    const ps = show.pyroSafety;
    if (ps?.on && ps.address >= 1 && ps.address <= 512) {
      const u = map.get(ps.universe), frame = u && u.enabled ? frames.get(u.output) : undefined;
      if (frame) frame[ps.address - 1] = this.sfxArmed && !this.blackout ? Math.max(0, Math.min(255, ps.value | 0)) : 0;
    }
    return frames;
  }

  /** This window's id: the bridge lets one window drive the lights at a time (two would fight and flash). */
  readonly clientId = Math.random().toString(36).slice(2, 10);
  /** Another Kinelight window is sending; this one is waiting. */
  blocked = false;
  private takeover = false;
  /** Set once the bridge says it knows about windows taking turns (an older bridge would refuse the extra header). */
  bridgeHasControl = false;
  onBlocked?: (blocked: boolean) => void;
  /** Make this window the one that sends to the lights. */
  takeControl() { this.takeover = true; this.lastSent = ''; }
  startOutput(base: () => string, onStatus?: (online: boolean) => void) {
    if (this.timer) return;
    // About 30 frames a second, from a worker tick: a background tab's own timers drop to once a second, which
    // would make the lights crawl whenever another tab or app is in front.
    this.timer = onTick(async () => {
      const now = performance.now();
      if (now - this.lastTick < 31) return;
      this.lastTick = now;
      const frames = this.compute(this.clock());
      // An edit-only backup Mac (its licence says no output) shows everything on screen but sends nothing to the lights.
      if (!this.outputAllowed) return;
      if (this.inFlight || now < this.retryAt) return;
      const body: Record<string, number[]> = {};
      frames.forEach((v, k) => (body[k] = Array.from(v)));
      const json = JSON.stringify({ universes: body });
      if (json === this.lastSent && now - this.lastSentAt < 1000) { this.stats.unchanged++; return; }
      // While another window is in control, only check now and then whether it has gone.
      if (this.blocked && !this.takeover && now - this.lastSentAt < 1500) return;
      this.inFlight = true;
      const t0 = performance.now();
      try {
        if (this.legacyBridge) {
          // An older bridge without /frame: send each universe through /dmx instead.
          await Promise.all(Object.entries(body).map(([u, values]) => fetch(`${base()}/dmx`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ universe: Number(u), address: 1, values }) })));
        } else {
          const r = await fetch(`${base()}/frame${this.takeover && this.bridgeHasControl ? '?takeover=1' : ''}`, { method: 'POST', headers: this.bridgeHasControl ? { 'Content-Type': 'application/json', 'X-Lumen-Client': this.clientId } : { 'Content-Type': 'application/json' }, body: json });
          if (r.status === 404) { this.legacyBridge = true; this.inFlight = false; return; }
          if (r.status === 409) {
            this.lastSentAt = now;
            if (!this.blocked) { this.blocked = true; this.onBlocked?.(true); }
            if (!this.online) { this.online = true; onStatus?.(true); }
            return;
          }
          this.takeover = false;
          if (this.blocked) { this.blocked = false; this.onBlocked?.(false); }
          if (!r.ok) throw new Error(String(r.status));
        }
        this.lastSent = json; this.lastSentAt = now;
        this.stats.sent++; this.stats.lastMs = performance.now() - t0; this.stats.lastAt = Date.now();
        if (!this.online) { this.online = true; onStatus?.(true); }
      } catch {
        this.stats.errors++;
        this.retryAt = now + 3000;
        if (this.online) { this.online = false; onStatus?.(false); }
      } finally { this.inFlight = false; }
    });
  }
  stopOutput() { this.timer?.(); this.timer = null; }
}

/** How a fixture looks right now, decoded from its output values. */
export function visualState(f: Fixture, v: number[], now: number) {
  const c = caps(f);
  const val = (i: number) => (i >= 0 ? v[i] || 0 : 0) / 255;
  let intensity = c.intensity.length ? Math.max(...c.intensity.map(val)) : 1;
  let rgb: [number, number, number] = [1, 0.93, 0.82];
  if (c.hasColor) {
    const avg = (r: Role) => { const l = c.color[r]; return l ? l.reduce((s, i) => s + val(i), 0) / l.length : 0; };
    const w = avg('white'), a = avg('amber'), uv = avg('uv'), lime = avg('lime');
    let r = avg('red') + w + a + uv * 0.35 + lime * 0.6, g = avg('green') + w + a * 0.6 + lime, b = avg('blue') + w * 0.95 + uv * 0.9;
    if (c.color.cyan || c.color.magenta || c.color.yellow) { r = (1 - avg('cyan')) * (c.color.red ? r : 1); g = (1 - avg('magenta')) * (c.color.green ? g : 1); b = (1 - avg('yellow')) * (c.color.blue ? b : 1); }
    const m = Math.max(r, g, b);
    if (!c.intensity.length) intensity = Math.min(1, m);
    rgb = m > 0 ? [r / m, g / m, b / m] : [0, 0, 0];
    if (m === 0) intensity = 0;
  }
  // Colour-wheel fixtures show the colour of the slot they're on.
  if (!c.hasColor && c.colorWheel.length) {
    const i = c.colorWheel[0], value = v[i] || 0;
    const slot = f.ranges?.[i]?.find((r) => r.c && value >= r.d[0] && value <= r.d[1]);
    if (slot?.c) { const h = slot.c.replace('#', ''); rgb = [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255]; }
  }
  // Shutter: open, closed or flashing, as the light's own channel table has it (see shutter.ts). The first shutter
  // channel that isn't open decides.
  for (const i of c.strobe) {
    const sh = shutterAt(f, i, v[i] || 0);
    if (sh.kind === 'open') continue;
    intensity *= shutterLevel(sh, now, f.id);
    break;
  }
  const pan = c.pan >= 0 ? (v[c.pan] * 256 + (c.panFine >= 0 ? v[c.panFine] : 0)) / 65535 : 0.5;
  const tilt = c.tilt >= 0 ? (v[c.tilt] * 256 + (c.tiltFine >= 0 ? v[c.tiltFine] : 0)) / 65535 : 0.5;
  const [bmin, bmax] = f.beam || [25, 25];
  const beam = c.zoom.length ? bmin + val(c.zoom[0]) * (bmax - bmin) : (bmin + bmax) / 2;
  // Not a light (a hoist, a switch…): nothing to see.
  if (!emitsLight(f)) intensity = 0;
  return { intensity: clamp(intensity), rgb, pan, tilt, beam, moving: c.hasPosition };
}
