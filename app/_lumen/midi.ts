'use client';
/**
 * MIDI control (Web MIDI): choose what a control does — a fader, the grand master, a group, any part of a light,
 * effects, tracking, pyro or a special effect — press Learn, then move the button or fader on the controller.
 * Mappings are kept on this computer.
 */
import { useEffect } from 'react';
import { apc, apcInput, isApc, startApc } from './apc';
import { buskActions, masterFaders, masterValue } from './busk';
import type { BuskLayer } from './types';
export const buskLayerKeys: BuskLayer[] = ['pulse', 'chase', 'colour', 'pan'];
import type { Kinelight } from './context';
import { outputs } from './outputs';
import { appAudio, fromSendId, KINELIGHT } from './appAudio';
import { player } from './player';
import { captureMidi, setMidiReplayer } from './midiRec';
/** True while the timeline is playing a recorded control back (so it isn't recorded again). */
let replaying = false;
import { PANELS, togglePanel } from './panels';
import { houseGo, houseOf, housePreset } from './house';
import { editFixtures, getHsv, setColor, setIntensity } from './prog';
import { runCommand, type RemoteCommand } from './remoteLink';
import { caps, fixtureRoles, hsvToRgb } from './roles';
import { isFiring, sfxConfig } from './sfx';
import { STROBE_HZ } from './engine';
import { lightsOf, lookLayer, overParts, specChannelCount, specLayer, type OverrideSpec } from './overrides';
import type { Fixture, Role } from './types';

/** Which lights a light control works on. */
export type LightScope = 'sel' | 'track' | `g${number}` | `f${number}`;
/** What part of the light. */
export type LightAttr = 'intensity' | 'hue' | 'sat' | 'pan' | 'tilt' | Role;

/** Everything a MIDI control can do. Faders (`fader: true` in midiKinds) follow the control; the rest are buttons. */
export type MidiTarget =
  | { t: 'go' } | { t: 'back' } | { t: 'blackout' } | { t: 'tap' } | { t: 'highlight' } | { t: 'release' }
  | { t: 'recordCue' } | { t: 'updateCue' } | { t: 'recordLook' } | { t: 'clear' } | { t: 'groupSlot'; id: number }
  | { t: 'soundLevel' } | { t: 'soundMute' } | { t: 'mixSend'; id: number } | { t: 'mixMaster'; id: number } | { t: 'mixMute'; id: number } | { t: 'mixSrcMute'; id: number } | { t: 'screenBrightness' } | { t: 'screenBlack' } | { t: 'sfxHold'; id: number }
  | { t: 'grandMaster' } | { t: 'tempo' } | { t: 'presetFade' }
  | { t: 'groupMaster'; id: number } | { t: 'groupFlash'; id: number; /** Seconds to come back down when it is let go (0 or none: at once). */ fade?: number } | { t: 'groupSelect'; id: number }
  | { t: 'look'; id: number } | { t: 'cue'; id: number }
  // A look mixed over whatever is running: a fader sets how far in; a button puts it in and takes it out (`mode`
  // 'hold': only while held). Taken out, the lights are what the show has again.
  | { t: 'lookFader'; id: number; mode?: 'toggle' | 'hold' }
  // Chosen parts (dimmer, colour, position, gobo, beam) of one or more groups / lights, set to chosen values, mixed over
  // whatever is running the same way. `fade`: seconds a button takes to put it in and take it out.
  | { t: 'override'; groups: number[]; fixtures?: number[]; spec: OverrideSpec; mode?: 'toggle' | 'hold'; fade?: number }
  | { t: 'light'; to: LightScope; attr: LightAttr; /** On a button, a dimmer is a flash: seconds to come back down when it is let go. */ fade?: number }
  // Flash and strobe buttons for any lights (a group's are groupFlash / groupStrobe): `fade` seconds to come back down; `rate` flashes a second.
  | { t: 'lightFlash'; to: LightScope; fade?: number } | { t: 'lightStrobe'; to: LightScope; rate?: number } | { t: 'groupStrobe'; id: number; rate?: number }
  | { t: 'fxSpeed'; id: number } | { t: 'fxSize'; id: number } | { t: 'fxStop' }
  | { t: 'trackAmount' } | { t: 'trackGlide' }
  | { t: 'pyroArm' } | { t: 'pyroDevice'; id: number } | { t: 'pyroFire'; id: number }
  | { t: 'sfxLevel'; id: number }
  | { t: 'buskFader' } | { t: 'buskToggle' } | { t: 'buskMaster'; id: number } | { t: 'buskLayer'; id: number }
  // The track and the show
  | { t: 'trackPlay' } | { t: 'trackPause' } | { t: 'trackPlayPause' } | { t: 'trackStart' }
  | { t: 'showPause' } | { t: 'panic' } | { t: 'lightsBack' } | { t: 'standbyUp' } | { t: 'standbyDown' }
  // House lights
  | { t: 'housePreset'; id: number } | { t: 'houseZone'; id: number } | { t: 'houseAll' }
  // The Control page: open / close a part of it
  | { t: 'panel'; id: number };
export type MidiKind = MidiTarget['t'];

/** Older mappings (before targets): the action names they used. */
type LegacyAction = 'go' | 'back' | 'blackout' | 'tap' | 'master' | `group:${number}` | `look:${number}`;
export type MidiMap = { key: string; target?: MidiTarget; action?: LegacyAction; label: string };

/** The kinds of thing to control, in the order of the first drop-down. `pick` says what has to be chosen next. */
export const midiKinds: { t: MidiKind; label: string; section: string; fader?: boolean; pick?: 'override' | 'group' | 'slot' | 'look' | 'cue' | 'effect' | 'pyro' | 'sfx' | 'light' | 'lights' | 'busk' | 'buskLayer' | 'house' | 'houseZone' | 'panel' | 'mixSend' | 'mixFeed' | 'mixSource' }[] = [
  { t: 'grandMaster', label: 'Grand master', section: 'Faders', fader: true },
  { t: 'groupMaster', label: 'Group fader', section: 'Faders', fader: true, pick: 'group' },
  { t: 'groupSlot', label: 'Group fader by position (1st, 2nd… group)', section: 'Faders', fader: true, pick: 'slot' },
  { t: 'trackAmount', label: 'Tracking amount (how much the lights follow)', section: 'Faders', fader: true },
  { t: 'tempo', label: 'Tempo (60–180 BPM)', section: 'Faders', fader: true },
  { t: 'presetFade', label: 'Preset fade time (0–10 s)', section: 'Faders', fader: true },
  { t: 'light', label: 'Light — dimmer, colour, position, beam…', section: 'Lights', fader: true, pick: 'light' },
  { t: 'override', label: 'Take over lights — chosen channels of one or more groups (colour, position, zoom, framing…)', section: 'Lights', fader: true, pick: 'override' },
  { t: 'groupSelect', label: 'Select a group', section: 'Lights', pick: 'group' },
  { t: 'groupFlash', label: 'Flash a group (while held)', section: 'Lights', pick: 'group' },
  { t: 'groupStrobe', label: 'Strobe a group (while held)', section: 'Lights', pick: 'group' },
  { t: 'lightFlash', label: 'Flash lights — selected, or one light (while held)', section: 'Lights', pick: 'lights' },
  { t: 'lightStrobe', label: 'Strobe lights — selected, or one light (while held)', section: 'Lights', pick: 'lights' },
  { t: 'highlight', label: 'Highlight on / off', section: 'Lights' },
  { t: 'release', label: 'Release the selected lights', section: 'Lights' },
  { t: 'clear', label: 'Clear (the programmer, back to the cues — and deselect)', section: 'Lights' },
  { t: 'go', label: 'GO', section: 'Show' },
  { t: 'back', label: 'Back', section: 'Show' },
  { t: 'recordCue', label: 'Record a cue', section: 'Show' },
  { t: 'updateCue', label: 'Update cue (save what’s on stage into the current cue)', section: 'Show' },
  { t: 'recordLook', label: 'Record a look', section: 'Show' },
  { t: 'cue', label: 'Go to a cue', section: 'Show', pick: 'cue' },
  { t: 'look', label: 'Fire a look', section: 'Show', pick: 'look' },
  { t: 'lookFader', label: 'Look on a fader — mixed over what’s running, back when it’s down', section: 'Show', fader: true, pick: 'look' },
  { t: 'blackout', label: 'Blackout on / off', section: 'Show' },
  { t: 'tap', label: 'Tap tempo', section: 'Show' },
  { t: 'showPause', label: 'Pause / carry on the show (everything holds)', section: 'Show' },
  { t: 'panic', label: 'Stop (panic — fades everything out)', section: 'Show' },
  { t: 'lightsBack', label: 'Lights back (after Stop or a blackout)', section: 'Show' },
  { t: 'standbyUp', label: 'Standby: up a line', section: 'Show' },
  { t: 'standbyDown', label: 'Standby: down a line', section: 'Show' },
  { t: 'trackPlayPause', label: 'Track: play / pause', section: 'Track' },
  { t: 'trackPlay', label: 'Track: play', section: 'Track' },
  { t: 'trackPause', label: 'Track: pause', section: 'Track' },
  { t: 'trackStart', label: 'Track: back to the start', section: 'Track' },
  { t: 'panel', label: 'Open / close a part of the Control page (faders, GO, cues, timeline…)', section: 'Screen', pick: 'panel' },
  { t: 'housePreset', label: 'House lights: go to a preset', section: 'House lights', pick: 'house' },
  { t: 'houseAll', label: 'House lights: all zones level', section: 'House lights', fader: true },
  { t: 'houseZone', label: 'House lights: one zone level', section: 'House lights', fader: true, pick: 'houseZone' },
  { t: 'fxSpeed', label: 'Effect speed', section: 'Effects', fader: true, pick: 'effect' },
  { t: 'fxSize', label: 'Effect size', section: 'Effects', fader: true, pick: 'effect' },
  { t: 'fxStop', label: 'Stop all effects', section: 'Effects' },
  { t: 'trackGlide', label: 'Tracking glide (smooth ↔ snappy)', section: 'Tracking', fader: true },
  { t: 'buskFader', label: 'Busk fader (cues ↔ busk)', section: 'Busk', fader: true },
  { t: 'buskMaster', label: 'Busk master (FX, size, spread, speed, dimmer, layers)', section: 'Busk', fader: true, pick: 'busk' },
  { t: 'buskToggle', label: 'Busk on / off', section: 'Busk' },
  { t: 'buskLayer', label: 'Busk effect layer on / off', section: 'Busk', pick: 'buskLayer' },
  { t: 'pyroArm', label: 'Arm / disarm the pyro system', section: 'Pyro' },
  { t: 'pyroDevice', label: 'Arm / make safe one device', section: 'Pyro', pick: 'pyro' },
  { t: 'pyroFire', label: 'Fire a device (only when armed)', section: 'Pyro', pick: 'pyro' },
  { t: 'sfxLevel', label: 'Special effect level (smoke, haze, fan…)', section: 'Special effects', fader: true, pick: 'sfx' },
  { t: 'sfxHold', label: 'Hold for smoke / haze / fan (runs while held)', section: 'Special effects', pick: 'sfx' },
  { t: 'soundLevel', label: 'Sound level', section: 'Sound & screen', fader: true },
  { t: 'soundMute', label: 'Sound mute on / off', section: 'Sound & screen' },
  { t: 'mixSend', label: 'Sound mixer fader — the show, an app or an input in a feed (FOH, foyer…)', section: 'Sound & screen', fader: true, pick: 'mixSend' },
  { t: 'mixMaster', label: 'Sound mixer feed master — a whole feed', section: 'Sound & screen', fader: true, pick: 'mixFeed' },
  { t: 'mixMute', label: 'Sound mixer output mute on / off — a whole feed (FOH, foyer…)', section: 'Sound & screen', pick: 'mixFeed' },
  { t: 'mixSrcMute', label: 'Sound mixer input / app mute on / off — a mic or an app, in every feed', section: 'Sound & screen', pick: 'mixSource' },
  { t: 'screenBrightness', label: 'Screen (video output) brightness', section: 'Sound & screen', fader: true },
  { t: 'screenBlack', label: 'Screen black on / off', section: 'Sound & screen' },
];
export const isFader = (t: MidiKind) => !!midiKinds.find((k) => k.t === t)?.fader;

/** The parts of a light a fader can drive (only those the chosen lights have are offered). */
export const lightAttrs: { attr: LightAttr; label: string; has: (f: Fixture) => boolean }[] = [
  { attr: 'intensity', label: 'Dimmer', has: (f) => f.kind !== 'sfx' },
  { attr: 'hue', label: 'Colour (hue)', has: (f) => caps(f).hasColor },
  { attr: 'sat', label: 'Saturation', has: (f) => caps(f).hasColor },
  ...(['red', 'green', 'blue', 'white', 'amber', 'uv', 'lime', 'cyan', 'magenta', 'yellow', 'cto'] as Role[]).map((r) => ({ attr: r as LightAttr, label: r === 'uv' ? 'UV' : r === 'cto' ? 'CTO / colour temp' : r[0].toUpperCase() + r.slice(1), has: (f: Fixture) => fixtureRoles(f).includes(r) })),
  { attr: 'pan', label: 'Pan', has: (f) => caps(f).hasPosition },
  { attr: 'tilt', label: 'Tilt', has: (f) => caps(f).hasPosition },
  ...(['zoom', 'focus', 'iris', 'frost', 'strobe', 'speed', 'gobo', 'goboRotation', 'prism', 'colorWheel'] as Role[]).map((r) => ({ attr: r as LightAttr, label: { zoom: 'Zoom', focus: 'Focus', iris: 'Iris', frost: 'Frost', strobe: 'Strobe / shutter', speed: 'Pan / tilt speed', gobo: 'Gobo', goboRotation: 'Gobo rotation', prism: 'Prism', colorWheel: 'Colour wheel' }[r as string] as string, has: (f: Fixture) => fixtureRoles(f).includes(r) })),
];

/** The lights a scope means right now. */
export function scopeFixtures(L: Kinelight, to: LightScope): Fixture[] {
  if (to === 'sel') return L.selectedFixtures;
  if (to === 'track') { const ids = new Set((L.show.tracking?.spots || []).flatMap((s) => s.fixtureIds)); return L.show.fixtures.filter((f) => ids.has(f.id)); }
  if (to[0] === 'g') { const g = L.show.groups.find((x) => x.id === Number(to.slice(1))); const ids = new Set(g?.fixtureIds || []); return L.show.fixtures.filter((f) => ids.has(f.id)); }
  return L.show.fixtures.filter((f) => f.id === Number(to.slice(1)));
}

/** A readable name for a target, e.g. "FOH Pars · Dimmer". */
export function targetLabel(L: Kinelight, x: MidiTarget): string {
  const kind = midiKinds.find((k) => k.t === x.t)?.label || x.t;
  const name = (list: { id: number; name: string }[], id: number) => list.find((i) => i.id === id)?.name || 'missing';
  switch (x.t) {
    case 'groupMaster': return `${name(L.show.groups, x.id)} fader`;
    case 'groupSlot': return `Group fader ${x.id}${L.show.groups[x.id - 1] ? ' · ' + L.show.groups[x.id - 1].name : ''}`;
    case 'groupFlash': return `Flash ${name(L.show.groups, x.id)}${x.fade ? ` · ${x.fade} s fade out` : ''}`;
    case 'groupStrobe': return `Strobe ${name(L.show.groups, x.id)} · ${x.rate || STROBE_HZ} a second`;
    case 'lightFlash': case 'lightStrobe': {
      const who = x.to === 'sel' ? 'selected lights' : x.to === 'track' ? 'tracking lights' : x.to[0] === 'g' ? name(L.show.groups, Number(x.to.slice(1))) : name(L.show.fixtures, Number(x.to.slice(1)));
      return x.t === 'lightFlash' ? `Flash ${who}${x.fade ? ` · ${x.fade} s fade out` : ''}` : `Strobe ${who} · ${x.rate || STROBE_HZ} a second`;
    }
    case 'groupSelect': return `Select ${name(L.show.groups, x.id)}`;
    case 'look': return `Look · ${name(L.show.looks, x.id)}`;
    case 'lookFader': return `${name(L.show.looks, x.id)} over the show${x.mode === 'hold' ? ' · while held' : ''}`;
    case 'override': {
      const who = [...x.groups.map((id) => name(L.show.groups, id)), ...(x.fixtures || []).map((id) => name(L.show.fixtures, id))].join(' + ') || 'no lights';
      const n = specChannelCount(x.spec);
      const what = x.spec.chans || x.spec.vdims ? `${n} channel${n === 1 ? '' : 's'}` : x.spec.parts.map((p) => overParts.find((o) => o.part === p)?.label.replace(/ \(.*\)$/, '')).join(', ') || 'nothing';
      return `${who} · ${what}${x.mode === 'hold' ? ' · while held' : ''}`;
    }
    case 'cue': { const c = L.cues.list.find((q) => q.id === x.id); return c ? `Go to cue ${c.number}${c.name ? ' · ' + c.name : ''}` : 'Go to a missing cue'; }
    case 'fxSpeed': case 'fxSize': { const e = L.effects.find((f) => f.id === x.id); return `${x.t === 'fxSpeed' ? 'Speed' : 'Size'} · ${x.id === 0 ? 'all effects' : e ? `${e.type} effect` : 'missing effect'}`; }
    case 'pyroDevice': return `Arm / safe · ${name(L.show.fixtures, x.id)}`;
    case 'pyroFire': return `Fire · ${name(L.show.fixtures, x.id)}`;
    case 'sfxLevel': return `${name(L.show.fixtures, x.id)} level`;
    case 'sfxHold': return `Hold · ${name(L.show.fixtures, x.id)}`;
    case 'housePreset': return `House · ${name(houseOf(L.show).presets, x.id)}`;
    case 'panel': return `Open / close · ${PANELS.find((p) => p.id === x.id)?.label || 'a panel'}`;
    case 'houseZone': return `House zone · ${name(houseOf(L.show).zones, x.id)}`;
    case 'light': {
      const who = x.to === 'sel' ? 'Selected lights' : x.to === 'track' ? 'Tracking lights' : x.to[0] === 'g' ? name(L.show.groups, Number(x.to.slice(1))) : name(L.show.fixtures, Number(x.to.slice(1)));
      return `${who} · ${lightAttrs.find((a) => a.attr === x.attr)?.label || x.attr}${x.attr === 'intensity' && x.fade ? ` · ${x.fade} s fade out` : ''}`;
    }
    case 'mixSend': { const { feed, source } = fromSendId(x.id); const f = appAudio.mixer.feeds.find((a) => a.id === feed); const s = source === KINELIGHT ? 'Show' : appAudio.mixer.sources.find((a) => a.id === source)?.name; return `${f?.name || 'Feed'} · ${s || 'missing'}`; }
    case 'mixMaster': case 'mixMute': { const f = appAudio.mixer.feeds.find((a) => a.id === x.id); return `${f?.name || 'Feed'} ${x.t === 'mixMute' ? 'mute' : 'master'}`; }
    case 'mixSrcMute': { const s = appAudio.mixer.sources.find((a) => a.id === x.id); return `${s?.name || 'Input'} mute`; }
    default: return kind.replace(/ \(.*\)$/, '');
  }
}
export const sameTarget = (a?: MidiTarget, b?: MidiTarget) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b);

const KEY = 'lumen-midi';
const load = (): MidiMap[] => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
class MidiStore {
  supported = typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator;
  enabled = false; devices: string[] = []; maps: MidiMap[] = []; learning: MidiTarget | null = null; last = ''; error = '';
  /**
   * Learning where what gets mapped depends on what is touched (Map MIDI on the Looks page): a fader or dial gets
   * `fader`'s target, a button `button`'s. `done` hears about the mapping made.
   */
  learnAny: { fader: MidiTarget; button: MidiTarget; done?: (m: MidiMap, fader: boolean) => void } | null = null;
  learnBoth(l: MidiStore['learnAny']) { this.learnAny = l; this.learning = null; this.emit(); }
  /** Latest value of each mapped control (0..1), for the meters next to each mapping. */
  values = new Map<string, number>();
  /** Bumped on every change, for useSyncExternalStore. */
  version = 0;
  private listeners = new Set<() => void>();
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  emit() { this.version++; this.listeners.forEach((f) => f()); }
  enable: () => Promise<void> = async () => {};
  learn(target: MidiTarget | null) { this.learning = target; this.emit(); }
  remove(key: string) { this.maps = this.maps.filter((m) => m.key !== key); save(); this.emit(); }
  /** Change what a learned control does (it stays on the same control). */
  retarget(key: string, target: MidiTarget) { this.maps = this.maps.map((m) => (m.key === key ? { key: m.key, label: m.label, target } : m)); save(); this.emit(); }
}
export const midi = new MidiStore();
function save() { try { localStorage.setItem(KEY, JSON.stringify(midi.maps)); localStorage.setItem(KEY + '-on', midi.enabled ? '1' : '0'); } catch { /* ignore */ } }

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** Drive one part of some lights to `v` (0..1). */
function driveLight(L: Kinelight, to: LightScope, attr: LightAttr, v: number) {
  const fx = scopeFixtures(L, to).filter((f) => f.kind !== 'sfx'); if (!fx.length) return;
  if (attr === 'intensity') { L.setProg((p) => setIntensity(p, fx, v)); return; }
  if (attr === 'hue' || attr === 'sat') {
    L.setProg((p) => {
      let next = p;
      for (const f of fx.filter((x) => caps(x).hasColor)) { const [h, s, val] = getHsv(f, next); next = setColor(next, [f], hsvToRgb(attr === 'hue' ? v : h, attr === 'sat' ? v : s || 1, val || 1)); }
      return next;
    });
    return;
  }
  if (attr === 'pan' || attr === 'tilt') {
    const raw = Math.round(v * 65535);
    L.setProg((p) => editFixtures(p, fx.filter((f) => caps(f).hasPosition), (f, vals) => {
      const c = caps(f), i = attr === 'pan' ? c.pan : c.tilt, fi = attr === 'pan' ? c.panFine : c.tiltFine;
      vals[i] = raw >> 8; if (fi >= 0) vals[fi] = raw & 255;
    }));
    return;
  }
  L.setProg((p) => editFixtures(p, fx, (f, vals) => fixtureRoles(f).forEach((r, i) => { if (r === attr) vals[i] = Math.round(v * 255); })));
}

/** Do what a control is mapped to. `value` 0..1 (faders), `pressed` true on a button press, false on release. */
/** Where a fader-type target is now (0..1), for picking a hardware fader up; null = no pick-up for this one. */
function levelOf(L: Kinelight, x: MidiTarget): number | null {
  switch (x.t) {
    case 'grandMaster': return L.show.grandMaster;
    case 'groupMaster': return L.show.groups.find((g) => g.id === x.id)?.master ?? null;
    case 'groupSlot': return L.show.groups[x.id - 1]?.master ?? null;
    case 'soundLevel': return outputs.sound.volume;
    case 'mixSend': { const { feed, source } = fromSendId(x.id); const f = appAudio.mixer.feeds.find((a) => a.id === feed); return f ? (f.main && source === KINELIGHT ? appAudio.masterOf(f) : appAudio.send(feed, source)) : null; }
    case 'mixMaster': { const f = appAudio.mixer.feeds.find((a) => a.id === x.id); return f ? appAudio.masterOf(f) : null; }
    case 'screenBrightness': return outputs.screen.brightness;
    case 'trackAmount': return L.show.tracking?.lightAmount ?? null;
    case 'buskMaster': { const m = masterFaders[x.id]; return m ? masterValue(L.busk.masters, m.key)[0] : null; }
    case 'buskFader': return L.engine.buskLevel;
    case 'lookFader': case 'override': return L.engine.overrideTarget(overrideKey(x));
    default: return null;
  }
}
const pickup = new Map<string, { live: boolean; last: number | null; applied: number | null; warned: number }>();
/**
 * A hardware fader (APC, MIDI) only takes over once it reaches where that control is now — so a fader sitting at the
 * bottom can't snap a group (or the grand master) to 0 the moment it's nudged. Moving the control on screen, or from the
 * iPad, lets go of it again until the fader comes back to it.
 */
export function hwFader(L: Kinelight, key: string, x: MidiTarget, value: number) {
  const cur = levelOf(L, x);
  if (cur == null) { perform(L, x, value, null); return; }
  let p = pickup.get(key);
  if (!p) { p = { live: false, last: null, applied: null, warned: 0 }; pickup.set(key, p); }
  if (p.live && p.applied != null && Math.abs(cur - p.applied) > 0.03) p.live = false;
  if (!p.live && (Math.abs(value - cur) <= 0.03 || (p.last != null && (p.last - cur) * (value - cur) <= 0))) p.live = true;
  p.last = value;
  if (!p.live) {
    const now = Date.now();
    if (now - p.warned > 3000) { p.warned = now; L.notify(`${targetLabel(L, x)} is at ${Math.round(cur * 100)}% — move the fader ${value < cur ? 'up' : 'down'} to it to take over`); }
    return;
  }
  p.applied = value;
  perform(L, x, value, null);
}

/** The engine's name for the layer a look-on-a-fader or take-over control makes. */
export const overrideKey = (x: Extract<MidiTarget, { t: 'lookFader' | 'override' }>) => (x.t === 'lookFader' ? `look:${x.id}` : `over:${JSON.stringify([x.groups, x.fixtures || [], x.spec])}`);

export function perform(L: Kinelight, x: MidiTarget, value: number, edge: 'press' | 'release' | null) {
  // REC on and the track playing: what the operator does is written on the piece's MIDI lane (midiRec.ts).
  if (!replaying) captureMidi(L, x, value, edge, targetLabel);
  const press = edge === 'press';
  switch (x.t) {
    case 'lookFader': case 'override': {
      const look = x.t === 'lookFader' ? L.show.looks.find((l) => l.id === x.id) : null;
      if (x.t === 'lookFader' && !look) return;
      const layer = look ? lookLayer(look) : x.t === 'override' ? specLayer(L.show, lightsOf(L.show, x.groups, x.fixtures), x.spec) : null;
      const key = overrideKey(x), secs = look ? look.fade || 0 : x.t === 'override' ? x.fade ?? 0.5 : 0;
      if (!edge) { L.engine.override(key, layer, value, 0); return; }
      if (x.mode === 'hold') L.engine.override(key, layer, press ? 1 : 0, secs);
      else if (press) L.engine.override(key, layer, L.engine.overrideTarget(key) > 0 ? 0 : 1, secs);
      return;
    }
    case 'grandMaster': L.setShow((s) => ({ ...s, grandMaster: value })); return;
    case 'groupMaster': L.setShow((s) => ({ ...s, groups: s.groups.map((g) => (g.id === x.id ? { ...g, master: value } : g)) })); return;
    case 'groupSlot': L.setShow((s) => ({ ...s, groups: s.groups.map((g, i) => (i === x.id - 1 ? { ...g, master: value } : g)) })); return;
    case 'tempo': L.setBpm(Math.round(60 + value * 120)); return;
    case 'presetFade': L.setPresetFade(Math.round(value * 100) / 10); return;
    case 'trackAmount': L.setShow((s) => (s.tracking ? { ...s, tracking: { ...s.tracking, lightAmount: value } } : s)); return;
    case 'trackGlide': L.setShow((s) => (s.tracking ? { ...s, tracking: { ...s.tracking, lightSmooth: value } } : s)); return;
    case 'light':
      // A button on a light's dimmer is a flash: full while it is held, then back to the level the show has — not to
      // zero, and nothing is written into the programmer (which would sit over the cues). A fader or knob sets the
      // dimmer as before.
      if (edge && x.attr === 'intensity') { L.flashLights(`light:${x.to}`, scopeFixtures(L, x.to).filter((f) => f.kind !== 'sfx').map((f) => f.id), press, x.fade); return; }
      driveLight(L, x.to, x.attr, value); return;
    case 'fxSpeed': L.setEffects((list) => list.map((e) => (x.id === 0 || e.id === x.id ? { ...e, speed: Math.round(0.05 * Math.pow(80, value) * 100) / 100 } : e))); return;
    case 'fxSize': L.setEffects((list) => list.map((e) => (x.id === 0 || e.id === x.id ? { ...e, size: value } : e))); return;
    case 'sfxLevel': {
      const f = L.show.fixtures.find((d) => d.id === x.id); if (!f) return;
      const ch = sfxConfig(f).fireChannel;
      L.setProg((p) => editFixtures(p, [f], (_f, vals) => { vals[ch] = Math.round(value * 255); }));
      return;
    }
    case 'houseAll': { const zs = houseOf(L.show).zones; houseGo(L.engine.house, L.setShow, L.show, Object.fromEntries(zs.map((z) => [z.id, value])), 0); return; }
    case 'houseZone': houseGo(L.engine.house, L.setShow, L.show, { [x.id]: value }, 0); return;
    case 'buskFader': L.busk.setLevel(value, false); if (value <= 0.01 || value >= 0.99) L.busk.setLevel(value, true); return;
    case 'buskMaster': { const m = masterFaders[x.id]; if (m) buskActions(L).master(m.key, value); return; }
    case 'groupFlash': if (edge) L.flash(x.id, press, x.fade); return;
    // (Flash and strobe buttons hold the lights they were pressed for: the same ones are let go, whatever is selected by then.)
    case 'groupStrobe': if (edge) L.strobeLights(`group:${x.id}`, L.show.groups.find((g) => g.id === x.id)?.fixtureIds || [], press, x.rate); return;
    case 'lightFlash': if (edge) L.flashLights(`light:${x.to}`, scopeFixtures(L, x.to).filter((f) => f.kind !== 'sfx').map((f) => f.id), press, x.fade); return;
    case 'lightStrobe': if (edge) L.strobeLights(`light:${x.to}`, scopeFixtures(L, x.to).filter((f) => f.kind !== 'sfx').map((f) => f.id), press, x.rate); return;
    case 'soundLevel': outputs.setSound({ volume: value }); return;
    case 'mixSend': { const { feed, source } = fromSendId(x.id); appAudio.setSend(feed, source, value); return; }
    case 'mixMaster': appAudio.setMaster(x.id, value); return;
    case 'screenBrightness': outputs.setScreen({ brightness: value }); return;
    case 'sfxHold': if (edge) { if (press) L.engine.sfxHold.set(x.id, 1); else L.engine.sfxHold.delete(x.id); } return;
    case 'pyroFire': {
      // Fires only if the system and the device are armed (L.sfx.fire checks). Held devices stop on release.
      const f = L.show.fixtures.find((d) => d.id === x.id); if (!f || !edge) return;
      if (press) L.sfx.fire(f.id, true); else if (sfxConfig(f).mode === 'hold') L.sfx.fire(f.id, false);
      return;
    }
  }
  if (!press) return;
  switch (x.t) {
    case 'go': L.cues.go(); break;
    case 'back': L.cues.back(); break;
    case 'blackout': L.setBlackout(!L.blackout); break;
    case 'tap': L.tap(); break;
    case 'highlight': L.toggleHighlight(); break;
    case 'recordCue': L.cues.record(); break;
    case 'updateCue': L.updateLive(); break;
    case 'recordLook': L.recordLook(); break;
    case 'clear': L.clearProgrammer(); break;
    case 'release': L.setProg((p) => { const levels = { ...p.levels }, vdim = { ...p.vdim }; L.selectedFixtures.forEach((f) => { delete levels[f.id]; delete vdim[f.id]; }); return { levels, vdim }; }); break;
    case 'groupSelect': { const g = L.show.groups.find((i) => i.id === x.id); if (g) L.select(g.fixtureIds); break; }
    case 'look': L.fireLook(x.id); break;
    case 'cue': if (L.cues.list.some((q) => q.id === x.id)) L.cues.goTo(x.id); break;
    case 'fxStop': L.setEffects(() => []); break;
    case 'buskToggle': L.busk.setOn(!L.busk.on); break;
    case 'buskLayer': { const k = buskLayerKeys[x.id]; if (k) buskActions(L).layerOn(k, !L.busk.masters.layers[k].on); break; }
    case 'pyroArm': L.sfx.setArmed(!L.sfx.armed); break;
    case 'panel': togglePanel(x.id); break;
    case 'trackPlay': if (player.track) void player.play().catch(() => {}); break;
    case 'trackPause': player.pause(); break;
    case 'trackPlayPause': if (player.track) { if (player.playing) player.pause(); else void player.play().catch(() => {}); } break;
    case 'trackStart': if (player.track) player.seek(player.track.trimStart || 0); break;
    case 'showPause': L.steps.pause(); break;
    case 'panic': L.steps.escape(); break;
    case 'lightsBack': L.steps.lightsBack(); break;
    case 'standbyUp': L.steps.standby(-1); break;
    case 'standbyDown': L.steps.standby(1); break;
    case 'housePreset': { const n = housePreset(L.engine.house, L.setShow, L.show, x.id, null); if (n) L.notify(`House → ${n}`); break; }
    case 'soundMute': outputs.setSound({ muted: !outputs.sound.muted }); break;
    case 'mixMute': { const f = appAudio.mixer.feeds.find((a) => a.id === x.id); if (f) { const m = !appAudio.mutedOf(f); appAudio.setMute(f.id, m); L.notify(`${f.name} ${m ? 'muted' : 'on'}`); } break; }
    case 'mixSrcMute': { const s = appAudio.mixer.sources.find((a) => a.id === x.id); if (s) { const m = !s.mute; appAudio.setSourceMute(s.id, m); L.notify(`${s.name} ${m ? 'muted' : 'on'}`); } break; }
    case 'screenBlack': outputs.setScreen({ black: !outputs.screen.black }); break;
    case 'pyroDevice': { const f = L.show.fixtures.find((d) => d.id === x.id); if (f && isFiring(sfxConfig(f).type)) L.sfx.toggleDevice(f.id); break; }
  }
}

export function useMidi(ref: React.MutableRefObject<Kinelight>) {
  // The timeline plays recorded controls back through here, with the show as it is now.
  useEffect(() => {
    setMidiReplayer((t, v, edge) => { replaying = true; try { perform(ref.current, t, v, edge); } finally { replaying = false; } });
    // For tests and the console: do a control as if it came from the controller.
    (window as unknown as { lumenMidiPerform?: unknown }).lumenMidiPerform = (t: MidiTarget, v: number, edge: 'press' | 'release' | null = null) => perform(ref.current, t, v, edge);
    return () => setMidiReplayer(null);
  }, [ref]);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('screen')) return; // second screens don't take MIDI
    midi.maps = load();
    const held = new Map<string, number>();
    const onMessage = (e: MIDIMessageEvent) => {
      const d = e.data; if (!d || d.length < 2) return;
      const kind = d[0] & 0xf0, ch = (d[0] & 0x0f) + 1, num = d[1], val = d.length > 2 ? d[2] : 0;
      if (kind !== 0x90 && kind !== 0x80 && kind !== 0xb0) return;
      const isCc = kind === 0xb0, key = `${isCc ? 'cc' : 'note'}:${ch}:${num}`;
      midi.last = `${isCc ? 'CC' : 'Note'} ${num} · ch ${ch} · ${kind === 0x80 ? 'off' : val}`;
      if (midi.learnAny) {
        const any = midi.learnAny, target = isCc ? any.fader : any.button;
        const made: MidiMap = { key, target, label: `${isCc ? 'CC' : 'Note'} ${num} (ch ${ch})` };
        midi.maps = [...midi.maps.filter((m) => m.key !== key && !sameTarget(m.target, any.fader) && !sameTarget(m.target, any.button)), made];
        midi.learnAny = null; save(); midi.emit(); any.done?.(made, isCc); return;
      }
      if (midi.learning) {
        const target = midi.learning;
        // One control does one thing: learning replaces whatever this control did before, and whatever control did this.
        midi.maps = [...midi.maps.filter((m) => m.key !== key && !sameTarget(m.target, target)), { key, target, label: `${isCc ? 'CC' : 'Note'} ${num} (ch ${ch})` }];
        midi.learning = null; save(); midi.emit(); return;
      }
      // The APC mini is switched off: nothing it sends does anything (learned controls included).
      if (!apc.enabled && isApc((e.currentTarget as MIDIInput | null)?.name)) return;
      const m = midi.maps.find((x) => x.key === key);
      const L = ref.current;
      // The APC mini mk2's own layout, for anything on it that hasn't been learned for something else.
      if (!m && apc.enabled && isApc((e.currentTarget as MIDIInput | null)?.name)) { apcInput(L, d[0], num, val); midi.emit(); return; }
      // A fader's value; a note is full while held. Buttons press on note-on (or a CC crossing half way) and release on the way back.
      const value = isCc ? val / 127 : kind === 0x90 && val > 0 ? 1 : 0;
      const prev = held.get(key) ?? 0; held.set(key, isCc ? val : value * 127);
      const edge: 'press' | 'release' | null = isCc ? (val > 63 && prev <= 63 ? 'press' : val <= 63 && prev > 63 ? 'release' : null) : value ? 'press' : 'release';
      if (m) midi.values.set(key, value);
      midi.emit();
      if (!m) return;
      if (m.target) { if (isCc && midiKinds.find((k) => k.t === m.target!.t)?.fader) hwFader(L, key, m.target, clamp01(value)); else perform(L, m.target, clamp01(value), edge); return; }
      // Older mappings.
      const a = m.action!;
      let cmd: RemoteCommand | null = null;
      if (a === 'master') cmd = { type: 'master', value };
      else if (a.startsWith('group:')) cmd = { type: 'group', index: Number(a.slice(6)), value };
      else if (edge !== 'press') return;
      else if (a.startsWith('look:')) cmd = { type: 'look', index: Number(a.slice(5)) };
      else cmd = { type: a } as RemoteCommand;
      if (cmd) runCommand(L, cmd);
    };
    let access: MIDIAccess | null = null, sysex = false;
    let apcOut: MIDIOutput | null = null, stopApc: (() => void) | null = null;
    const attach = () => {
      if (!access) return;
      midi.devices = [...access.inputs.values()].filter((i) => i.state !== 'disconnected').map((i) => i.name || 'MIDI device');
      access.inputs.forEach((i) => { i.onmidimessage = onMessage; });
      // Lights on the APC mini mk2: start when it's plugged in, stop when it's unplugged.
      const out = [...access.outputs.values()].find((o) => isApc(o.name) && o.state !== 'disconnected') || null;
      if (out !== apcOut) { stopApc?.(); stopApc = null; apcOut = out; if (out) stopApc = startApc(() => ref.current, out, sysex); }
      midi.emit();
    };
    midi.enable = async () => {
      if (!midi.supported) { midi.error = 'No MIDI here — use the Kinelight app or Chrome on the Mac'; midi.emit(); return; }
      try {
        // SysEx lets the APC's pads show exact colours; without it they use the nearest colour they know.
        try { access = await navigator.requestMIDIAccess({ sysex: true }); sysex = true; } catch { access = await navigator.requestMIDIAccess(); sysex = false; }
        access.onstatechange = attach; midi.enabled = true; midi.error = ''; save(); attach();
      }
      catch { midi.error = 'MIDI was blocked — allow it and try again'; midi.emit(); }
    };
    let on = false; try { on = localStorage.getItem(KEY + '-on') === '1'; } catch { /* ignore */ }
    if (on) void midi.enable();
    return () => { stopApc?.(); access?.inputs.forEach((i) => { i.onmidimessage = null; }); };
  }, [ref]);
}
if (typeof window !== 'undefined') (window as unknown as { lumenMidi: MidiStore }).lumenMidi = midi;
