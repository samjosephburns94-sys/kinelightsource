'use client';
/**
 * Akai APC mini mk2 — Kinelight's own controller. Works as soon as it's plugged in, with lights on every pad.
 * Every button and fader can be changed by clicking it in the picture on the MIDI screen (the layout is kept on this
 * computer). Out of the box:
 *
 *   bottom 1–5   pages: User (your own pads) · Groups · Cues · Looks · Colours & levels
 *   bottom 6–8   yours to set — the 8th is Tap tempo (flashes on every beat)
 *   right side   GO · Back · Record cue · Record look · Clear · Highlight · Stop effects · Blackout
 *   faders 1–8   the first eight group faders · fader 9 the grand master
 *   Shift        held: add groups to the selection / flash a group
 *
 * Anything learned in the MIDI list takes over from the APC layout for that control.
 * Pad colours are sent as exact RGB (SysEx); without SysEx they use the nearest colour the pad knows.
 */
import type { Kinelight } from './context';
import { hwFader, perform, type MidiTarget } from './midi';
import { outputs } from './outputs';
import { applyPalette } from './palettes';
import { player } from './player';
import { getColor, getIntensity, setColor, setIntensity } from './prog';
import { caps, hexToRgb } from './roles';
import { sfxConfig } from './sfx';

type RGB = [number, number, number];
export type ApcPage = 'user' | 'groups' | 'cues' | 'looks' | 'colours';
export const apcPages: { id: ApcPage; label: string }[] = [
  { id: 'user', label: 'User' }, { id: 'groups', label: 'Groups' }, { id: 'cues', label: 'Cues' }, { id: 'looks', label: 'Looks' }, { id: 'colours', label: 'Colours & levels' },
];

export const PAD0 = 0, TRACK0 = 100, SCENE0 = 112, SHIFT = 122, FADER0 = 48;
/** Pads are listed top-left first (reading order); the controller numbers them from the bottom-left. */
export const padNote = (i: number) => (7 - Math.floor(i / 8)) * 8 + (i % 8);
const padIndex = (note: number) => (7 - Math.floor(note / 8)) * 8 + (note % 8);

export const apcColours: [string, RGB][] = [
  ['Red', [1, 0, 0]], ['Orange', [1, 0.35, 0]], ['Amber', [1, 0.6, 0]], ['Yellow', [1, 0.95, 0]], ['Lime', [0.6, 1, 0]], ['Green', [0, 1, 0]], ['Mint', [0, 1, 0.5]], ['Cyan', [0, 1, 1]],
  ['Sky', [0, 0.55, 1]], ['Blue', [0, 0, 1]], ['Indigo', [0.3, 0, 1]], ['Purple', [0.6, 0, 1]], ['Magenta', [1, 0, 1]], ['Pink', [1, 0.2, 0.5]], ['Warm white', [1, 0.8, 0.55]], ['White', [1, 1, 1]],
];
const levels = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1];

// ---------- the layout (what every button does) ----------
export type ApcLayout = {
  side: (MidiTarget | null)[];
  /** Bottom buttons after the page buttons (6, 7, 8). */
  track: (MidiTarget | null)[];
  /** 'shift' = works as Shift; a target = does that instead; null = nothing. */
  shift: MidiTarget | 'shift' | null;
  faders: (MidiTarget | null)[];
  /** Pads with their own action, per page (on Groups / Cues / Looks / Colours this replaces what the page puts there). */
  pads: Partial<Record<ApcPage, Record<number, MidiTarget | null>>>;
  /** Shift + a group's pad flashes the group: seconds it takes to come back down when the pad is let go (0 or none: at once). */
  flashFade?: number;
};
export const defaultLayout = (): ApcLayout => ({
  side: [{ t: 'go' }, { t: 'back' }, { t: 'recordCue' }, { t: 'recordLook' }, { t: 'clear' }, { t: 'highlight' }, { t: 'fxStop' }, { t: 'blackout' }],
  track: [null, null, { t: 'tap' }],
  shift: 'shift',
  faders: [...Array.from({ length: 8 }, (_, i) => ({ t: 'groupSlot', id: i + 1 }) as MidiTarget), { t: 'grandMaster' }],
  pads: {},
});
const LAYOUT_KEY = 'kinelight-apc-layout';

/** State that lives only while Kinelight is open (and the layout, kept on this computer). */
class ApcState {
  page: ApcPage = 'groups';
  shift = false;
  /** Pads to light up briefly after a press (index → until), and pads held down. */
  blips = new Map<number, number>();
  held = new Set<number>();
  frame: RGB[] = Array.from({ length: 64 }, () => [0, 0, 0] as RGB);
  connected = false;
  sysex = false;
  /** Test pattern (every pad white, red, green, blue in turn) until this time. */
  testUntil = 0;
  test() { this.testUntil = performance.now() + 4000; }
  // Off until it's switched on again on the MIDI screen (while it's off, nothing from the APC reaches the lights).
  enabled = (() => { try { return localStorage.getItem('kinelight-apc-on') === '1'; } catch { return false; } })();
  layout: ApcLayout = (() => {
    try { const v = JSON.parse(localStorage.getItem(LAYOUT_KEY) || 'null'); if (v && Array.isArray(v.side)) return { ...defaultLayout(), ...v }; } catch { /* ignore */ }
    return defaultLayout();
  })();
  setEnabled(on: boolean) { this.enabled = on; try { localStorage.setItem('kinelight-apc-on', on ? '1' : '0'); } catch { /* ignore */ } }
  setLayout(fn: (l: ApcLayout) => ApcLayout) { this.layout = fn(this.layout); try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(this.layout)); } catch { /* ignore */ } }
}
export const apc = new ApcState();
export const isApc = (name?: string | null) => /apc\s*mini/i.test(name || '');

// ---------- what the pages hold ----------
const looksOf = (L: Kinelight) => L.show.looks.filter((l) => l.showId === L.show.activeShow);
const colourPalettes = (L: Kinelight) => (L.show.palettes || []).filter((p) => p.kind === 'color').slice(0, 16);
const isSelected = (L: Kinelight, ids: number[]) => ids.length > 0 && ids.every((id) => L.selection.includes(id));
/** The action a pad has of its own on a page (undefined = the page decides). */
export const padOverride = (page: ApcPage, i: number) => apc.layout.pads[page]?.[i];

/** What the page itself puts on a pad, in words (for the editor). */
export function pageItem(L: Kinelight, page: ApcPage, i: number): string | null {
  switch (page) {
    case 'groups': return L.show.groups[i] ? `Group · ${L.show.groups[i].name}` : null;
    case 'cues': { const c = L.cues.list[i]; return c ? `Cue ${c.number}${c.name ? ' · ' + c.name : ''}` : null; }
    case 'looks': return looksOf(L)[i] ? `Look · ${looksOf(L)[i].name}` : null;
    case 'colours': return i < 16 ? `Colour · ${apcColours[i][0]}` : i < 32 ? (colourPalettes(L)[i - 16] ? `Palette · ${colourPalettes(L)[i - 16].name}` : null) : i >= 56 ? `Level ${Math.round(levels[i - 56] * 100)}%` : null;
    default: return null;
  }
}

/** Every button, fader and pad doing nothing (Shift stays Shift; the pages still fill their own pads). */
export const emptyLayout = (): ApcLayout => ({ side: Array(8).fill(null), track: Array(3).fill(null), shift: 'shift', faders: Array(9).fill(null), pads: {} });

/** A saved layout read back: only if it really is one. */
export function readLayout(v: unknown): ApcLayout | null {
  const l = (v && typeof v === 'object' && 'layout' in v ? (v as { layout: unknown }).layout : v) as Partial<ApcLayout> | null;
  if (!l || !Array.isArray(l.side) || !Array.isArray(l.faders)) return null;
  return { ...defaultLayout(), ...l, pads: l.pads && typeof l.pads === 'object' ? l.pads : {} };
}

/** What a pad does on a page, as something that can be put on another pad (null = nothing there; 'fixed' = the page's own, which can't move). */
function padContent(L: Kinelight, page: ApcPage, i: number): MidiTarget | null | 'fixed' {
  const own = padOverride(page, i); if (own !== undefined) return own;
  if (page === 'groups') return L.show.groups[i] ? { t: 'groupSelect', id: L.show.groups[i].id } : null;
  if (page === 'cues') return L.cues.list[i] ? { t: 'cue', id: L.cues.list[i].id } : null;
  if (page === 'looks') return looksOf(L)[i] ? { t: 'look', id: looksOf(L)[i].id } : null;
  if (page === 'colours') return pageItem(L, page, i) ? 'fixed' : null;
  return null;
}

/**
 * Drag a pad onto another on the page showing: what it does goes there, and what was there comes back (they swap).
 * Returns what to say, or null when there was nothing to move.
 */
export function movePad(L: Kinelight, from: number, to: number): string | null {
  if (from === to) return null;
  const page = apc.page, a = padContent(L, page, from), b = padContent(L, page, to);
  if (a === 'fixed' || b === 'fixed') return 'The colours and levels on this page stay where they are — pads you set yourself can be moved';
  if (!a) return null;
  apc.setLayout((l) => {
    const pads = { ...(l.pads[page] || {}) };
    pads[to] = a;
    if (b) pads[from] = b; else if (page === 'user') delete pads[from]; else pads[from] = null;
    return { ...l, pads: { ...l.pads, [page]: pads } };
  });
  return b ? 'Pads swapped' : 'Pad moved';
}

// ---------- presses ----------
const run = (L: Kinelight, x: MidiTarget | null | undefined, value: number, edge: 'press' | 'release' | null) => { if (x) perform(L, x, value, edge); };

/** A note or CC from the APC that nothing learned has claimed. */
export function apcInput(L: Kinelight, status: number, num: number, val: number) {
  const kind = status & 0xf0, lay = apc.layout;
  // On the Busk page the 9 faders become the busk masters: FX, Size, Spread, Speed, Dimmer, Pulse, Chase, Colour, Pan.
  if (kind === 0xb0) { if (num >= FADER0 && num <= FADER0 + 8) { const x = L.view === 'busk' ? { t: 'buskMaster', id: num - FADER0 } as MidiTarget : lay.faders[num - FADER0]; if (x) hwFader(L, `apc:${L.view === 'busk' ? 'b' : 'f'}${num}`, x, val / 127); } return; }
  const down = kind === 0x90 && val > 0, edge = down ? 'press' : 'release', v = down ? 1 : 0;
  if (num === SHIFT) { if (lay.shift === 'shift') apc.shift = down; else run(L, lay.shift, v, edge); return; }
  if (num >= TRACK0 && num < TRACK0 + 8) {
    const i = num - TRACK0;
    if (i < apcPages.length) { if (down) { apc.page = apcPages[i].id; L.notify(`APC: ${apcPages[i].label}`); } return; }
    run(L, lay.track[i - apcPages.length], v, edge); return;
  }
  if (num >= SCENE0 && num < SCENE0 + 8) { run(L, lay.side[num - SCENE0], v, edge); return; }
  if (num >= PAD0 && num < PAD0 + 64) {
    const i = padIndex(num);
    if (down) apc.held.add(i); else apc.held.delete(i);
    const own = padOverride(apc.page, i);
    if (own !== undefined) { run(L, own, v, edge); return; }
    pad(L, i, down);
  }
}

function pad(L: Kinelight, i: number, down: boolean) {
  const blip = () => apc.blips.set(i, performance.now() + 450);
  switch (apc.page) {
    case 'groups': {
      const g = L.show.groups[i]; if (!g) return;
      // (A pad let go always lets its flash go — even if Shift was let go first, which used to leave the group stuck at full.)
      if (!down && L.engine.flashGroups.has(g.id)) { L.flash(g.id, false, apc.layout.flashFade || 0); return; }
      if (apc.shift) { L.flash(g.id, down, apc.layout.flashFade || 0); return; } // Shift held: flash while the pad is down
      if (!down) return;
      L.select(isSelected(L, g.fixtureIds) && L.selection.length === g.fixtureIds.length ? [] : g.fixtureIds, 'replace');
      return;
    }
    case 'cues': { const c = L.cues.list[i]; if (c && down) { L.cues.goTo(c.id); blip(); } return; }
    case 'looks': { const l = looksOf(L)[i]; if (l && down) { L.fireLook(l.id); blip(); } return; }
    case 'colours': {
      if (!down) return;
      const sel = L.selectedFixtures;
      if (!sel.length) { L.notify('Select some lights first (Groups page)'); return; }
      if (i < 16) { L.fadeProg((p) => setColor(p, sel, apcColours[i][1])); blip(); return; }
      const pals = colourPalettes(L);
      if (i < 32 && pals[i - 16]) { const r = applyPalette(L.show, L.prog, sel, pals[i - 16]); L.setProg(() => r.prog); if (r.show !== L.show) L.setShow(() => r.show); blip(); return; }
      if (i >= 56) L.fadeProg((p) => setIntensity(p, sel, levels[i - 56]));
      return;
    }
  }
}

// ---------- lights ----------
const scale = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];
const DIM = 0.14;
type Clock = { pulse: number; blink: boolean; onBeat: boolean };

/** How a button doing `x` should light (pads use the colour; single-colour buttons light when it's bright). */
export function targetLight(L: Kinelight, x: MidiTarget, clock: Clock, held: boolean): RGB {
  const on = (c: RGB, lit: boolean): RGB => (held ? [1, 1, 1] : scale(c, lit ? 1 : 0.18));
  const flashing = (c: RGB): RGB => (clock.blink ? c : scale(c, 0.25));
  const group = (id: number) => L.show.groups.find((g) => g.id === id);
  switch (x.t) {
    case 'go': return on([0.2, 1, 0.1], L.cues.list.length > 0);
    case 'back': return on([1, 0.6, 0], L.cues.current != null);
    case 'tap': return on([1, 1, 1], clock.onBeat);
    case 'blackout': return L.blackout ? flashing([1, 0, 0]) : on([1, 0, 0], false);
    case 'highlight': return on([1, 1, 1], L.highlightOn);
    case 'release': return on([1, 0.85, 0.3], Object.keys(L.prog.levels).length > 0 || L.selection.length > 0);
    case 'clear': return on([1, 0.85, 0.3], L.progDirty || L.selection.length > 0);
    case 'recordCue': case 'recordLook': return on([1, 0.1, 0.1], player.recording);
    case 'fxStop': return L.effects.length ? flashing([0.7, 0.3, 1]) : on([0.7, 0.3, 1], false);
    case 'groupStrobe': { const g = group(x.id); return g ? on(hexToRgb(g.color), false) : [0, 0, 0]; }
    case 'groupSelect': case 'groupFlash': case 'groupMaster': {
      const g = group(x.id); if (!g) return [0, 0, 0];
      return on(hexToRgb(g.color), x.t === 'groupFlash' ? L.engine.flashGroups.has(g.id) : x.t === 'groupMaster' ? g.master > 0.5 : isSelected(L, g.fixtureIds));
    }
    case 'groupSlot': { const g = L.show.groups[x.id - 1]; return g ? on(hexToRgb(g.color), g.master > 0.5) : [0, 0, 0]; }
    case 'look': { const l = L.show.looks.find((k) => k.id === x.id); return on(l ? hexToRgb(l.color || '#a3e635') : [0.6, 1, 0.2], false); }
    case 'cue': return x.id === L.cues.current ? scale([0.2, 1, 0.1], clock.pulse) : on([1, 1, 1], false);
    case 'grandMaster': return on([1, 1, 1], L.show.grandMaster > 0.5);
    case 'pyroArm': return L.sfx.armed ? flashing([1, 0.05, 0]) : on([1, 0.35, 0], false);
    case 'pyroDevice': case 'pyroFire': {
      const armed = L.sfx.armedIds.includes(x.id);
      return L.sfx.firingIds.includes(x.id) ? [1, 1, 1] : armed && L.sfx.armed ? flashing([1, 0.05, 0]) : on([1, 0.35, 0], armed);
    }
    case 'sfxLevel': { const f = L.show.fixtures.find((d) => d.id === x.id); const v = f ? (L.prog.levels[f.id]?.[sfxConfig(f).fireChannel] ?? 0) / 255 : 0; return held ? [1, 1, 1] : scale([0.1, 0.6, 1], 0.12 + 0.88 * v); }
    case 'trackAmount': return on([0.1, 0.9, 1], (L.show.tracking?.lightAmount ?? 1) > 0.5);
    case 'sfxHold': return held || L.engine.sfxHold.has(x.id) ? [0.3, 0.8, 1] : scale([0.1, 0.6, 1], 0.2);
    case 'soundMute': return outputs.sound.muted ? flashing([1, 0, 0]) : on([0.2, 1, 0.3], true);
    case 'screenBlack': return outputs.screen.black ? flashing([1, 1, 1]) : on([1, 1, 1], false);
    case 'soundLevel': return on([0.2, 1, 0.3], outputs.sound.volume > 0.5);
    case 'screenBrightness': return on([1, 1, 1], outputs.screen.brightness > 0.5);
    default: return on([0.8, 0.8, 0.8], false);
  }
}

/** Work out every LED for this moment. */
export function apcFrame(L: Kinelight, now: number): { pads: RGB[]; side: number[]; track: number[]; shift: boolean } {
  if (apc.testUntil > now) {
    const c = ([[1, 1, 1], [1, 0, 0], [0, 1, 0], [0, 0, 1]] as RGB[])[Math.min(3, Math.floor((4000 - (apc.testUntil - now)) / 1000))];
    return { pads: Array.from({ length: 64 }, () => c), side: Array(8).fill(1), track: Array(8).fill(1), shift: false };
  }
  const pads: RGB[] = Array.from({ length: 64 }, () => [0, 0, 0] as RGB);
  const beat = ((((now - L.tempo.anchor) / 60000) * L.tempo.bpm) % 1 + 1) % 1;
  const clock: Clock = { pulse: 0.55 + 0.45 * Math.cos(beat * Math.PI * 2), blink: Math.floor(now / 250) % 2 === 0, onBeat: beat < 0.18 };
  const blipped = (i: number) => (apc.blips.get(i) ?? 0) > now;
  switch (apc.page) {
    case 'groups': L.show.groups.slice(0, 64).forEach((g, i) => {
      const c = hexToRgb(g.color), on = isSelected(L, g.fixtureIds), flashing = L.engine.flashGroups.has(g.id);
      pads[i] = flashing ? [1, 1, 1] : scale(c, on ? 1 : DIM + 0.1 * g.master);
    }); break;
    case 'cues': {
      // The live cue pulses on the beat, the next one is white, ones already run are dim green, the rest dim white.
      const list = L.cues.list, cur = list.findIndex((c) => c.id === L.cues.current);
      list.slice(0, 64).forEach((_c, i) => {
        pads[i] = blipped(i) ? [1, 1, 1] : cur >= 0 && i === cur ? scale([0.2, 1, 0.1], clock.pulse) : i === cur + 1 ? [1, 1, 1] : cur >= 0 && i < cur ? scale([0.2, 1, 0.1], DIM) : scale([1, 1, 1], DIM * 0.8);
      });
      break;
    }
    case 'looks': looksOf(L).slice(0, 64).forEach((l, i) => { pads[i] = blipped(i) ? [1, 1, 1] : scale(hexToRgb(l.color || '#a3e635'), 0.35); }); break;
    case 'colours': {
      const first = L.selectedFixtures.find((f) => caps(f).hasColor) || L.selectedFixtures[0];
      const cur = first ? getColor(first, L.prog) : null, lvl = first ? getIntensity(first, L.prog) : 0;
      const near = (c: RGB) => !!cur && Math.abs(cur[0] - c[0]) + Math.abs(cur[1] - c[1]) + Math.abs(cur[2] - c[2]) < 0.25;
      apcColours.forEach(([, c], i) => { pads[i] = blipped(i) || near(c) ? c : scale(c, 0.3); });
      colourPalettes(L).forEach((p, i) => { const c: RGB = p.rgb ? [p.rgb[0], p.rgb[1], p.rgb[2]] : [1, 1, 1]; pads[16 + i] = blipped(16 + i) ? [1, 1, 1] : scale(c, 0.35); });
      levels.forEach((v, k) => { pads[56 + k] = first && lvl >= v - 0.02 && v > 0 ? scale([1, 1, 1], 0.25 + 0.75 * v) : k === 0 ? [0.25, 0.02, 0.02] : scale([1, 1, 1], 0.05); });
      break;
    }
  }
  // Pads with their own action on this page.
  for (const [k, x] of Object.entries(apc.layout.pads[apc.page] || {})) { const i = Number(k); pads[i] = x ? targetLight(L, x, clock, apc.held.has(i)) : [0, 0, 0]; }
  const single = (x: MidiTarget | null | undefined) => (x && Math.max(...targetLight(L, x, clock, false)) > 0.5 ? 1 : 0);
  const pageIdx = apcPages.findIndex((p) => p.id === apc.page);
  return { pads, side: apc.layout.side.map(single), track: [...apcPages.map((_, i) => (i === pageIdx ? 1 : 0)), ...apc.layout.track.map(single)], shift: apc.shift };
}

// ---------- sending ----------
/** The pad's own colours (velocity → colour) for when SysEx isn't allowed. */
const paletteColours: [number, RGB][] = [[72, [1, 0, 0]], [87, [0, 1, 0]], [41, [0, 0, 1]], [74, [1, 1, 0]], [78, [0, 1, 1]], [61, [1, 0.4, 0]], [67, [0.6, 0, 1]], [95, [1, 0.2, 0.6]], [96, [1, 0.6, 0]], [33, [0, 0.8, 0.6]], [3, [1, 1, 1]]];
function nearestVelocity(c: RGB): [number, number] {
  const lvl = Math.max(...c); if (lvl < 0.005) return [0, 0];
  const n: RGB = [c[0] / lvl, c[1] / lvl, c[2] / lvl];
  let best = paletteColours[0], d = 9;
  for (const p of paletteColours) { const x = Math.abs(p[1][0] - n[0]) + Math.abs(p[1][1] - n[1]) + Math.abs(p[1][2] - n[2]); if (x < d) { d = x; best = p; } }
  // MIDI channel 0–6 sets the brightness (10% … 100%).
  return [best[0], Math.max(1, Math.min(6, Math.round(lvl * 6)))];
}

/**
 * 0..1 colour → 0..255 for the pad. A little gamma keeps dim colours colourful, and anything that's meant to be lit
 * never drops below a level the pad's LEDs actually show (very low values — dim whites especially — stay dark).
 */
export function padRgb(c: RGB): [number, number, number] {
  const v = c.map((x) => Math.pow(Math.max(0, Math.min(1, x)), 1.4) * 255);
  const top = Math.max(...v), FLOOR = 46;
  if (top > 0.5 && top < FLOOR) { const k = FLOOR / top; return v.map((x) => Math.round(x * k)) as [number, number, number]; }
  return v.map((x) => Math.round(x)) as [number, number, number];
}

/** Keep the APC's lights in step with the show. Returns a stop function. */
export function startApc(getL: () => Kinelight, out: MIDIOutput, sysex: boolean): () => void {
  apc.connected = true; apc.sysex = sysex;
  const lastPads: string[] = Array(64).fill(''), lastSide = Array(8).fill(-1), lastTrack = Array(8).fill(-1);
  const send = (b: number[]) => { try { out.send(b); } catch { /* unplugged */ } };
  let wasOn = true;
  const tick = () => {
    if (!apc.enabled) {
      if (wasOn) { wasOn = false; apcDark(out); lastPads.fill(''); lastSide.fill(-1); lastTrack.fill(-1); }
      return;
    }
    wasOn = true;
    const { pads, side, track } = apcFrame(getL(), performance.now());
    apc.frame = pads;
    pads.forEach((c, i) => {
      const [r, g, b] = padRgb(c);
      const key = `${r},${g},${b}`; if (key === lastPads[i]) return; lastPads[i] = key;
      const note = padNote(i);
      if (sysex) send([0xf0, 0x47, 0x7f, 0x4f, 0x24, 0x00, 0x08, note, note, r >> 7, r & 0x7f, g >> 7, g & 0x7f, b >> 7, b & 0x7f, 0xf7]);
      else { const [vel, ch] = nearestVelocity(c); send([0x90 | ch, note, vel]); }
    });
    side.forEach((v, i) => { if (v !== lastSide[i]) { lastSide[i] = v; send([0x90, SCENE0 + i, v]); } });
    track.forEach((v, i) => { if (v !== lastTrack[i]) { lastTrack[i] = v; send([0x90, TRACK0 + i, v]); } });
  };
  const t = setInterval(tick, 40);
  tick();
  return () => { clearInterval(t); apc.connected = false; apcDark(out); };
}

/** All the APC's lights off. */
export function apcDark(out: MIDIOutput | null) {
  if (!out) return;
  try { for (let i = 0; i < 64; i++) out.send([0x96, padNote(i), 0]); for (let i = 0; i < 8; i++) { out.send([0x90, SCENE0 + i, 0]); out.send([0x90, TRACK0 + i, 0]); } } catch { /* ignore */ }
}
