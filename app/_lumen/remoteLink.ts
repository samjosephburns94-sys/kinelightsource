'use client';
/**
 * The link between this Kinelight window and the phone remote / OSC / MIDI: every 250 ms it tells the bridge what the
 * phone should show (cues, faders, looks) and picks up any buttons pressed on the phone or sent by OSC.
 * Commands from MIDI run through the same runCommand().
 */
import { useEffect, useRef } from 'react';
import { activeProduction, findTrack, mapTracks } from './acts';
import { inkFor, lxLen, roColor, roItems, stepLabel, stepRun, timerSecs } from './runningOrder';
import { houseGo, housePreset } from './house';
import { stepPeaks } from './peakCache';
/** A short waveform (0..99) for the phone to draw behind an item. */
const small = (pk?: number[] | null, n = 64) => (pk?.length ? Array.from({ length: n }, (_, i) => { let m = 0; for (let k = Math.floor((i / n) * pk.length); k < Math.max(Math.floor((i / n) * pk.length) + 1, Math.floor(((i + 1) / n) * pk.length)); k++) m = Math.max(m, pk[k] || 0); return Math.round(m * 99); }) : null);
import { outputs } from './outputs';
import { look } from './look';
import { player } from './player';
import { wallFade } from './wallFade';
import { laneInfo } from './timeline';
import { isFiring, sfxConfig } from './sfx';
import type { TimelineEvent } from './types';
import type { Kinelight } from './context';
import { editFixtures, getColor, getPanTilt, setColor, setIntensity, setRoleLevel } from './prog';
import { patternNames, type Pattern } from './spread';
import { clearRefs } from './palettes';
import { baseValues } from './engine';
import { caps, fixtureRoles } from './roles';
import { aimAtFloor, buskActions, buskSnapshot, remoteBuskActions, stagePlan } from './busk';

export type RemoteCommand =
  // Attribute Controller: one attribute of the selected lights to a level (0..1), or back to its home value
  | { type: 'attr'; role: string; value: number } | { type: 'attrHome'; role: string }
  | { type: 'go' } | { type: 'back' } | { type: 'tap' }
  | { type: 'blackout'; on?: boolean }
  | { type: 'master'; value: number }
  | { type: 'group'; id?: number; index?: number; value: number }
  | { type: 'look'; id?: number; index?: number }
  | { type: 'goto'; id: number }
  | { type: 'step'; id: number }
  | { type: 'runPiece'; id: number } | { type: 'pause' } | { type: 'panic' } | { type: 'lightsBack' } | { type: 'timerEnd' } | { type: 'backLine' } | { type: 'standby'; d: number }
  | { type: 'houseZone'; id: number; value: number; fade?: number } | { type: 'housePreset'; id: number }
  | { type: 'cueNumber'; number: number }
  | { type: 'select'; groupId?: number; all?: boolean; none?: boolean }
  | { type: 'nudge'; dx: number; dy: number; big?: boolean }
  | { type: 'level'; value: number }
  | { type: 'highlight' }
  // Phone focus: step light by light, pick odd / even…, zoom and focus, update the live cue
  | { type: 'stepLight'; dir: number } | { type: 'pattern'; kind: string } | { type: 'beam'; role: 'zoom' | 'focus'; value: number } | { type: 'updateCue' }
  // iPad: the timeline, outputs and special effects
  | { type: 'seek'; time: number } | { type: 'play' } | { type: 'pause' } | { type: 'load'; id: number }
  | { type: 'eventMove'; id: number; time?: number; duration?: number | null; level?: number; fadeIn?: number; fadeOut?: number }
  /** iPad timeline: drag a cue's end to set its fade (the cue of this timeline event). */
  | { type: 'cueFade'; id: number; fade: number }
  | { type: 'cueStack'; on: boolean }
  | { type: 'eventDelete'; id: number }
  | { type: 'eventAdd'; kind: TimelineEvent['kind']; time: number; ref?: number; group?: number; on?: boolean }
  | { type: 'recordCueAt'; time: number }
  | { type: 'sound'; volume?: number; muted?: boolean } | { type: 'screen'; brightness?: number; black?: boolean }
  | { type: 'sfxHold'; id: number; on: boolean } | { type: 'pyroFire'; id: number; on: boolean }
  | { type: 'fxStop' } | { type: 'trackAmount'; value: number } | { type: 'flash'; id: number; on: boolean }
  | { type: 'color'; rgb: [number, number, number] } | { type: 'recordCue' } | { type: 'recordLook' } | { type: 'clear' }
  // iPad busk page: any busk action, by name (see buskActions)
  | { type: 'busk'; action: string; args?: unknown[] }
  // Stage plan (iPad and phone): pick lights, point the movers at the floor
  | { type: 'stageSelect'; ids: number[]; mode?: 'replace' | 'add' | 'toggle' } | { type: 'stageAim'; x: number; z: number }
  | { type: 'remoteView'; view: string };

const BUSK_OK = new Set(remoteBuskActions);
/** The attributes the Attribute Controller's dials can set (pan, tilt and the dimmer have their own handling). */
const ATTR_ROLES = new Set(['strobe', 'zoom', 'focus', 'iris', 'frost', 'gobo', 'goboRotation', 'prism', 'colorWheel', 'cto', 'speed', 'white', 'amber', 'uv']);
/** Where the selected lights are on each attribute (average, 0..1) and how many of them have it. */
function attrState(L: Kinelight) {
  const sel = L.selectedFixtures, sums: Record<string, { v: number; n: number }> = {};
  const add = (k: string, v: number) => { const s = (sums[k] ||= { v: 0, n: 0 }); s.v += v; s.n++; };
  let rgb: [number, number, number] = [0, 0, 0], nc = 0;
  for (const f of sel) {
    const k = caps(f), roles = fixtureRoles(f), vals = baseValues(f, L.prog);
    if (k.hasPosition) { const pt = getPanTilt(f, L.prog); add('pan', pt.pan); add('tilt', pt.tilt); }
    if (k.intensity.length) add('intensity', vals[k.intensity[0]] / 255); else if (k.hasColor) add('intensity', L.prog.vdim[f.id] ?? 0);
    roles.forEach((r, i) => { if (ATTR_ROLES.has(r) && !/auto/i.test(f.channelNames[i] || '')) add(r, (vals[i] * 256 + (roles[i + 1] === 'fine' ? vals[i + 1] : 0)) / (roles[i + 1] === 'fine' ? 65535 : 65280)); });
    if (k.hasColor) { const c = getColor(f, L.prog); rgb = [rgb[0] + c[0], rgb[1] + c[1], rgb[2] + c[2]]; nc++; }
  }
  const roles: Record<string, { v: number; n: number }> = {};
  for (const [k, s] of Object.entries(sums)) roles[k] = { v: Math.round((s.v / s.n) * 1000) / 1000, n: s.n };
  return { n: sel.length, roles, rgb: nc ? rgb.map((x) => Math.round((x / nc) * 100) / 100) : null, colour: nc };
}

const clamp = (v: number) => Math.max(0, Math.min(1, Number(v) || 0));

export function runCommand(L: Kinelight, c: RemoteCommand) {
  switch (c.type) {
    case 'attr': {
      const sel = L.selectedFixtures, v = clamp(c.value); if (!sel.length) break;
      if (c.role === 'intensity') { L.setProg((p) => setIntensity(p, sel, v)); break; }
      if (c.role === 'pan' || c.role === 'tilt') {
        const movers = sel.filter((f) => caps(f).hasPosition); if (!movers.length) break;
        L.setProg((p) => editFixtures(p, movers, (f, vals) => { const k = caps(f), raw = Math.round(v * 65535), hi = c.role === 'pan' ? k.pan : k.tilt, lo = c.role === 'pan' ? k.panFine : k.tiltFine; vals[hi] = raw >> 8; if (lo >= 0) vals[lo] = raw & 255; }));
        break;
      }
      if (ATTR_ROLES.has(c.role)) L.setProg((p) => setRoleLevel(p, sel, c.role as Parameters<typeof setRoleLevel>[2], v));
      break;
    }
    case 'attrHome': {
      const sel = L.selectedFixtures; if (!sel.length || !(ATTR_ROLES.has(c.role) || c.role === 'pan' || c.role === 'tilt' || c.role === 'intensity')) break;
      // Back to each light's own home value for that attribute (and its fine channel).
      L.setProg((p) => editFixtures(p, sel, (f, vals) => { const roles = fixtureRoles(f); roles.forEach((r, i) => { const mine = r === c.role || (c.role === 'pan' && r === 'panFine') || (c.role === 'tilt' && r === 'tiltFine') || (c.role === 'intensity' && r === 'intensityFine'); if (!mine) return; vals[i] = f.homeValues?.[i] ?? 0; if (roles[i + 1] === 'fine') vals[i + 1] = f.homeValues?.[i + 1] ?? 0; }); }));
      break;
    }
    case 'go': L.cues.go(); break;
    case 'back': L.cues.back(); break;
    case 'tap': L.tap(); break;
    case 'blackout': L.setBlackout(c.on ?? !L.blackout); break;
    case 'master': L.setShow((s) => ({ ...s, grandMaster: clamp(c.value) })); break;
    case 'group': {
      const g = c.id != null ? L.show.groups.find((x) => x.id === c.id) : L.show.groups[(c.index || 1) - 1];
      if (g) L.setShow((s) => ({ ...s, groups: s.groups.map((x) => (x.id === g.id ? { ...x, master: clamp(c.value) } : x)) }));
      break;
    }
    case 'look': {
      const looks = L.show.looks.filter((l) => l.showId === L.show.activeShow);
      const l = c.id != null ? looks.find((x) => x.id === c.id) : looks[(c.index || 1) - 1];
      if (l) L.fireLook(l.id);
      break;
    }
    case 'goto': if (L.cues.list.some((x) => x.id === c.id)) L.cues.goTo(c.id); break;
    case 'step': { const lx = activeProduction(L.show)?.lx?.find((x) => x.id === Number(c.id)); if (lx) L.steps.run(lx); break; }
    case 'runPiece': L.steps.runPiece(Number(c.id)); break;
    case 'pause': L.steps.pause(); break;
    case 'panic': L.steps.escape(); break;
    case 'lightsBack': L.steps.lightsBack(); break;
    case 'timerEnd': if (L.steps.timerPop) L.steps.seekShow(L.steps.timerPop.endAt - 150); break;
    case 'backLine': L.steps.back(); break;
    case 'standby': L.steps.standby(Number(c.d) < 0 ? -1 : 1); break;
    // House lights from the phone: a zone to a level (dragged = straight there, or faded), or a preset.
    case 'houseZone': { const z = L.show.house?.zones?.find((x) => x.id === Number(c.id)); if (z) houseGo(L.engine.house, L.setShow, L.show, { [z.id]: Math.max(0, Math.min(1, Number(c.value) || 0)) }, c.fade == null ? 0 : Math.max(0, Number(c.fade) || 0)); break; }
    case 'housePreset': housePreset(L.engine.house, L.setShow, L.show, Number(c.id), null); break;
    case 'select': {
      if (c.none) L.select([]);
      else if (c.all) L.select(L.show.fixtures.filter((f) => f.position && f.kind !== 'sfx').map((f) => f.id));
      else { const g = L.show.groups.find((x) => x.id === c.groupId); if (g) { const all = g.fixtureIds.length > 0 && g.fixtureIds.every((x) => L.selection.includes(x)); if (all) L.select(L.selection.filter((x) => !g.fixtureIds.includes(x)), 'replace'); else L.select(g.fixtureIds, 'add'); } }
      break;
    }
    case 'level': L.setProg((p) => setIntensity(p, L.selectedFixtures, clamp(c.value))); break;
    case 'highlight': L.toggleHighlight(); break;
    case 'stepLight': L.stepLight(Number(c.dir) < 0 ? -1 : 1); break;
    case 'pattern': if (patternNames.some((x) => x[0] === c.kind)) L.selectPattern(c.kind as Pattern); break;
    case 'beam': if (c.role === 'zoom' || c.role === 'focus') L.setProg((p) => clearRefs(setRoleLevel(p, L.selectedFixtures, c.role, clamp(c.value)), L.selectedFixtures, 'beam')); break;
    case 'updateCue': L.updateLive(); break;
    case 'nudge': {
      // Same as the arrow keys on Control: pan / tilt of the selected moving lights.
      const movers = L.selectedFixtures.filter((f) => caps(f).hasPosition); if (!movers.length) break;
      const step = c.big ? 0.02 : 0.004, dp = Math.sign(c.dx) * step, dt = Math.sign(c.dy) * step;
      L.setProg((p) => editFixtures(p, movers, (f, v) => {
        const pt = getPanTilt(f, { levels: { [f.id]: v }, vdim: {} }), k = caps(f);
        const P = Math.round(Math.max(0, Math.min(1, pt.pan + dp)) * 65535), T = Math.round(Math.max(0, Math.min(1, pt.tilt + dt)) * 65535);
        v[k.pan] = P >> 8; if (k.panFine >= 0) v[k.panFine] = P & 255;
        v[k.tilt] = T >> 8; if (k.tiltFine >= 0) v[k.tiltFine] = T & 255;
      }));
      break;
    }
    case 'cueNumber': { const q = L.cues.list.find((x) => Math.abs(x.number - c.number) < 1e-6); if (q) L.cues.goTo(q.id); break; }
    case 'seek': player.seek(Math.max(0, Number(c.time) || 0)); break;
    case 'play': void player.play().catch(() => {}); break;
    case 'pause': player.pause(); break;
    case 'load': { const t = findTrack(L.show, c.id); if (t) { L.cues.setSong(t.id); if (t.audio || t.video) void player.load(t, { dark: !player.playing }); } break; }
    case 'eventMove': case 'eventDelete': case 'eventAdd': {
      const tr = player.track; if (!tr) break;
      L.setShow((s) => mapTracks(s, (t) => {
        if (t.id !== tr.id) return t;
        if (c.type === 'eventDelete') return { ...t, events: t.events.filter((e) => e.id !== c.id) };
        if (c.type === 'eventAdd') {
          const ev: TimelineEvent = { id: Date.now() + Math.floor(Math.random() * 1000), time: Math.max(0, Math.round(c.time * 100) / 100), kind: c.kind, ...(c.ref != null ? { ref: c.ref } : {}), ...(c.group != null ? { group: c.group } : {}), ...(c.kind === 'blackout' ? { on: c.on ?? true } : {}), ...(c.kind === 'pyro' ? { duration: 0.5 } : {}), ...(c.kind === 'follow' ? { spots: L.show.tracking?.spots || [] } : {}), ...(c.kind === 'videoMap' || c.kind === 'videoWall' ? { level: 1, fadeIn: 2, fadeOut: 2 } : {}) };
          return { ...t, events: [...t.events, ev] };
        }
        return { ...t, events: t.events.map((e) => (e.id !== c.id ? e : { ...e, ...(c.time != null ? { time: Math.max(0, Math.round(c.time * 100) / 100) } : {}), ...(c.duration !== undefined ? { duration: c.duration == null ? undefined : Math.max(0.1, Math.round(c.duration * 100) / 100) } : {}), ...(c.level != null ? { level: e.kind === 'videoMap' || e.kind === 'videoWall' ? clamp(c.level) : Math.max(0.01, clamp(c.level)) } : {}), ...(c.fadeIn != null ? { fadeIn: Math.max(0, c.fadeIn) } : {}), ...(c.fadeOut != null ? { fadeOut: Math.max(0, c.fadeOut) } : {}) })) };
      }));
      break;
    }
    case 'cueFade': {
      const tr = player.track; const ev = tr?.events.find((e) => e.id === c.id); if (!ev || ev.kind !== 'cue' || ev.ref == null) break;
      const f = Math.max(0, Math.round(c.fade * 10) / 10);
      L.setShow((s) => ({ ...s, cues: (s.cues || []).map((q) => (q.id === ev.ref ? { ...q, fade: f, ...(q.fadeDown != null ? { fadeDown: f } : {}) } : q)) }));
      break;
    }
    case 'cueStack': { const tr = player.track; if (tr) L.setShow((s) => mapTracks(s, (t) => (t.id === tr.id ? { ...t, cueStack: !!c.on } : t))); break; }
    case 'recordCueAt': if (player.track) L.cues.record(undefined, player.track.id, Math.max(0, c.time)); break;
    case 'sound': outputs.setSound({ ...(c.volume != null ? { volume: clamp(c.volume) } : {}), ...(c.muted != null ? { muted: !!c.muted } : {}) }); break;
    case 'screen': outputs.setScreen({ ...(c.brightness != null ? { brightness: clamp(c.brightness) } : {}), ...(c.black != null ? { black: !!c.black } : {}) }); break;
    case 'sfxHold': if (c.on) L.engine.sfxHold.set(c.id, 1); else L.engine.sfxHold.delete(c.id); break;
    case 'pyroFire': L.sfx.fire(c.id, !!c.on); break;
    case 'fxStop': L.setEffects(() => []); break;
    case 'trackAmount': L.setShow((s) => (s.tracking ? { ...s, tracking: { ...s.tracking, lightAmount: clamp(c.value) } } : s)); break;
    case 'flash': L.flash(c.id, !!c.on); break;
    case 'color': if (L.selectedFixtures.length) L.fadeProg((p) => setColor(p, L.selectedFixtures, c.rgb.map(clamp) as [number, number, number])); break;
    case 'recordCue': L.cues.record(); break;
    case 'recordLook': L.recordLook(); break;
    case 'clear': L.clearProgrammer(); break;
    case 'stageSelect': L.select((Array.isArray(c.ids) ? c.ids : []).map(Number).filter((n) => Number.isFinite(n)).slice(0, 2000), c.mode === 'add' || c.mode === 'toggle' ? c.mode : 'replace'); break;
    case 'stageAim': aimAtFloor(L, Number(c.x) || 0, Number(c.z) || 0, 'live'); break;
    case 'remoteView': L.busk.remoteView(String(c.view)); break;
    case 'busk': {
      L.busk.remoteView('busk');
      if (!BUSK_OK.has(c.action)) break;
      const fn = (buskActions(L) as unknown as Record<string, (...a: unknown[]) => void>)[c.action];
      fn?.(...(Array.isArray(c.args) ? c.args.slice(0, 4) : []));
      break;
    }
  }
}

function phoneState(L: Kinelight) {
  const prod = activeProduction(L.show);
  const where = new Map<number, { piece: string; act: string }>();
  prod?.acts.forEach((a, ai) => a.tracks.forEach((t, ti) => where.set(t.id, { piece: `${ai + 1}.${ti + 1} ${t.name}`, act: `ACT ${ai + 1} · ${a.name}` })));
  const { list, current, run } = L.cues;
  const i = list.findIndex((c) => c.id === current);
  const busy = run && run.id === current;
  const t = busy ? (performance.now() - run!.at) / 1000 : 0;
  const fade = busy ? (run!.fade > 0 ? Math.max(0, Math.min(1, (t - run!.delay) / run!.fade)) : 1) : 1;
  // The running order's line numbers and what's running / standing by (the phone shows the same GO panel).
  const lineOf = new Map<string, number>(); for (const ln of L.steps.lines) lineOf.set(ln.kind === 'step' ? 's' + ln.lx.id : ln.kind === 'cue' ? 'c' + ln.cue.id : 'p' + ln.track.id, ln.n);
  const nx = L.steps.next(), ro = L.steps.ro, cur = L.steps.lines[L.steps.pos];
  const livePiece = player.playing && player.track && player.track.id > 0 ? player.track.id : cur?.kind === 'cue' ? cur.cue.trackId ?? null : cur?.kind === 'piece' ? cur.track.id : null;
  const nowLabel = !cur ? 'Ready' : cur.kind === 'step' ? stepLabel(L.show, cur.lx) : cur.kind === 'cue' ? `Q${cur.cue.number}${cur.cue.name ? ' ' + cur.cue.name : ''}` : cur.track.name;
  const house = L.show.house;
  return {
    // Show mode on the Mac puts the iPad on its show screen: the tracker on top, the last / next lines underneath.
    showMode: (() => { try { return localStorage.getItem('kinelight-shows-mode') === 'show' && L.view === 'cues'; } catch { return false; } })(),
    around: [-2, -1, 0, 1, 2].map((d) => {
      const k = L.steps.pos + d, ln = L.steps.lines[k]; if (!ln) return null;
      const label = ln.kind === 'step' ? stepLabel(L.show, ln.lx) : ln.kind === 'cue' ? `Q${ln.cue.number}${ln.cue.name ? ' ' + ln.cue.name : ''} · ${findTrack(L.show, ln.cue.trackId)?.name || ''}` : ln.track.name;
      const kind = ln.kind === 'step' ? ln.lx.kind : ln.kind;
      return { d, n: ln.n, label, kind, color: ln.kind === 'step' ? roColor(L.show, ln.lx.kind) : '#8fd14f', ranAt: L.steps.ranAt[k] ?? null };
    }),
    media: player.track && player.media ? { piece: player.track.id > 0, waveId: player.track.id > 0 ? (findTrack(L.show, player.track.id)?.audio || findTrack(L.show, player.track.id)?.video)?.mediaId ?? null : null, name: player.track.name, t: player.time, dur: player.duration || player.track.duration || 0, playing: player.playing, wave: player.track.id > 0 ? small(findTrack(L.show, player.track.id)?.peaks, 400) : (() => { const lx = activeProduction(L.show)?.lx?.find((x) => x.id === -player.track!.id); return lx?.media ? small(stepPeaks.get(lx.media.mediaId), 400) : null; })(), events: player.track.id > 0 ? (findTrack(L.show, player.track.id)?.events || []).map((e) => { if (e.kind === 'cue') { const c = list.find((x) => x.id === e.ref); return { kind: 'cue', t: e.time, label: c ? `Q${c.number}` : 'Q', delay: c?.delay || 0, fade: c?.fade || 0 }; } return { kind: e.kind, t: e.time, on: e.on, dur: e.duration || (e.kind === 'fxStop' ? 4 : 0), fi: e.kind === 'pyro' ? 0 : e.fadeIn ?? (e.kind === 'blackout' ? 2 : 0), fo: e.kind === 'pyro' ? 0 : e.fadeOut ?? (e.kind === 'blackout' ? 2 : 0) }; }) : [], trimStart: player.track.id > 0 ? findTrack(L.show, player.track.id)?.trimStart : undefined, trimEnd: player.track.id > 0 ? findTrack(L.show, player.track.id)?.trimEnd : undefined } : null,
    // The chain of things that will go by themselves from here (for the iPad tracker), with start times on the Mac's clock.
    chain: (() => {
      const playingId = player.track && player.track.id < 0 ? -player.track.id : null;
      // The whole show around now (what has run too, so the iPad shows the previous track faded), minus what's
      // playing (the iPad draws that as the track).
      const stepK = playingId != null ? L.steps.lines.findIndex((l) => l.kind === 'step' && l.lx.id === playingId) : -1;
      return L.steps.timeline().filter((it) => !(player.track && player.track.id > 0 && it.trackId === player.track.id) && !(stepK >= 0 && it.k === stepK))
        .map((it) => ({ ...it, wave: it.wave ? (small(it.wave, 200) || []).map((v) => v / 99) : null }));
    })(),
    now: Date.now(),
    nextFade: (() => { const nl = L.steps.lines[L.steps.pos + 1]; return !nl ? 0 : nl.kind === 'cue' ? Math.max((nl.cue.delay || 0) + nl.cue.fade, (nl.cue.delayOut ?? nl.cue.delay ?? 0) + (nl.cue.fadeDown ?? nl.cue.fade)) : nl.kind === 'step' && nl.lx.kind === 'house' ? nl.lx.fade ?? L.show.house?.presets?.find((x) => x.id === nl.lx.preset)?.fade ?? 0 : 0; })(),
    run: { pos: L.steps.pos, now: nowLabel, nowN: cur?.n ?? null, next: nx.label, nextN: nx.n ?? null, nextAt: ro?.nextAt ?? null, nextLen: ro?.nextLen ?? 0, paused: L.steps.paused,
      // What's running (and how far through), and what's standing by — for the phone's show list.
      // A timer that's running: when it ends (the iPad counts it down itself).
      timer: L.steps.timerPop,
      active: ro?.lxId != null ? { kind: 'step', id: ro.lxId, p: ro.len > 0 ? Math.min(1, ((L.steps.pausedAt?.wall ?? Date.now()) - ro.at) / 1000 / ro.len) : 1 } : livePiece != null ? { kind: 'piece', id: livePiece, p: player.track?.id === livePiece && player.duration ? Math.min(1, player.time / player.duration) : 0, t: player.track?.id === livePiece ? player.time : 0 } : null,
      standby: nx.lx != null ? { kind: 'step', id: nx.lx } : nx.piece != null ? { kind: 'piece', id: nx.piece } : null },
    // The show as the phone lists it: pieces and steps (no cues), with Q numbers, lengths and how each hands over.
    show2: roItems(prod, list, true).flatMap((it): Record<string, unknown>[] => {
      if (it.t === 'break') return [{ t: 'break', text: it.lx.note || '' }];
      if (it.t === 'step') return [{ t: 'step', n: lineOf.get('s' + it.lx.id) ?? null, id: it.lx.id, kind: it.lx.kind, text: stepLabel(L.show, it.lx), len: it.lx.kind === 'timer' ? timerSecs(it.lx) : it.lx.kind === 'wait' ? it.lx.wait ?? 10 : it.lx.kind === 'house' ? it.lx.fade ?? L.show.house?.presets?.find((x) => x.id === it.lx.preset)?.fade ?? 0 : lxLen(it.lx), follow: it.lx.kind === 'wait' ? `${it.lx.wait ?? 10} s wait` : it.lx.follow != null ? `${it.lx.follow} s delay${it.lx.followEnd === false ? ' from start' : ''}` : null, color: roColor(L.show, it.lx.kind), ink: inkFor(roColor(L.show, it.lx.kind)), waveId: it.lx.media?.mediaId ?? null, wave: it.lx.media ? small(stepPeaks.get(it.lx.media.mediaId), ro?.lxId === it.lx.id ? 300 : 64) : null }];
      if (it.t === 'piece') { const t = findTrack(L.show, it.id); const firstN = L.steps.lines.find((ln) => (ln.kind === 'cue' && ln.cue.trackId === it.id) || (ln.kind === 'piece' && ln.track.id === it.id))?.n ?? null; const d = t ? Math.max(0, (t.trimEnd || t.duration || 0) - (t.trimStart || 0)) : 0; return [{ t: 'piece', id: it.id, n: firstN, text: it.text, len: d, cues: list.filter((c) => c.trackId === it.id).length, wave: small(t?.peaks, livePiece === it.id ? 300 : 64), follow: t?.autoNext != null ? `${t.autoNextStart ? 'from the start' : 'track ends'} · ${t.autoNext} s delay` : null }]; }
      if (it.t === 'gap' || it.t === 'act') return [{ t: 'head', kind: it.t === 'gap' ? it.kind : 'act', text: it.text + (it.t === 'gap' && it.mins ? ` · ${it.mins} min` : '') }];
      return [];
    }),
    // The video wall's and the video mapping's levels (iPad Show view faders).
    video: { wall: L.show.videoWall ? Math.round((L.show.videoWall.mode === 'black' ? 0 : wallFade.now(L.show.videoWall.brightness ?? 1)) * 1000) / 1000 : null, map: L.show.videoMap ? Math.round((L.show.videoMap.amount ?? 0) * 1000) / 1000 : null },
    house: house ? { zones: house.zones.map((z) => ({ id: z.id, name: z.name, color: z.color, level: z.level, now: Math.round((L.engine.house.full ? 1 : L.engine.house.level(z.id)) * 1000) / 1000, fadeUp: z.fadeUp, fadeDown: z.fadeDown })), presets: house.presets.map((p) => ({ id: p.id, name: p.name, color: p.color })) } : null,
    show: prod?.name || L.show.shows.find((s) => s.id === L.show.activeShow)?.name || 'Kinelight',
    cues: list.map((c) => ({ id: c.id, number: c.number, name: c.name, note: c.note || '', fade: c.fade, ...(c.trackId != null && where.get(c.trackId) ? where.get(c.trackId) : { piece: '', act: '' }) })),
    current, next: list[i + 1]?.id ?? null, fade,
    // The whole running order for the phone: pre-show, intervals, post-show and the steps between pieces, with their colours.
    order: roItems(prod, list).map((it) => it.t === 'cue' ? { t: 'cue', id: it.cue.id, n: lineOf.get('c' + it.cue.id) } : it.t === 'step' ? { t: 'step', n: lineOf.get('s' + it.lx.id), id: it.lx.id, kind: it.lx.kind, text: stepLabel(L.show, it.lx), sub: prod ? stepRun(prod, L.show, it.lx) : '', color: roColor(L.show, it.lx.kind), ink: inkFor(roColor(L.show, it.lx.kind)), playing: L.steps.playing === it.lx.id } : it.t === 'gap' ? { t: 'head', kind: it.kind, text: it.text + (it.mins ? ` · ${it.mins} min` : '') } : it.t === 'piece' ? { t: 'piece', id: it.id, text: it.text } : { t: 'head', kind: 'act', text: 'text' in it ? it.text : '' }),
    blackout: L.blackout, master: L.show.grandMaster,
    groups: L.show.groups.map((g) => ({ id: g.id, name: g.name, color: g.color, master: g.master, count: g.fixtureIds.length, on: g.fixtureIds.length > 0 && g.fixtureIds.every((id) => L.selection.includes(id)) })),
    looks: L.show.looks.filter((l) => l.showId === L.show.activeShow).map((l) => ({ id: l.id, name: l.name, color: l.color })),
    bpm: L.tempo.bpm,
    showStart: L.showClock.start,
    selection: { count: L.selectedFixtures.length, names: L.selectedFixtures.slice(0, 3).map((f) => f.name), movers: L.selectedFixtures.filter((f) => caps(f).hasPosition).length, highlight: L.highlightOn,
      // Focus: the light you're on, and its zoom / focus (0..1, null when it has none).
      one: L.selectedFixtures.length === 1 ? `${L.selectedFixtures[0].fid} · ${L.selectedFixtures[0].name}` : null,
      zoom: roleLevel(L, 'zoom'), focus: roleLevel(L, 'focus'),
      liveCue: L.cues.list.find((q) => q.id === L.cues.current)?.number ?? null },
    attr: attrState(L),
    ...ipadState(L),
  };
}

/** The first selected light's zoom or focus (0..1), or null if none of them have it. */
function roleLevel(L: Kinelight, role: 'zoom' | 'focus'): number | null {
  for (const f of L.selectedFixtures) {
    const roles = fixtureRoles(f), i = roles.indexOf(role); if (i < 0) continue;
    const v = baseValues(f, L.prog);
    return ((v[i] || 0) * 256 + (roles[i + 1] === 'fine' ? v[i + 1] || 0 : 0)) / 65535;
  }
  return null;
}

export function useRemoteLink(ref: React.MutableRefObject<Kinelight>, base: () => string) {
  const after = useRef(-1);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('screen')) return; // second screens don't take commands
    let stop = false, timer = 0, lastState = '', remotes = 0;
    const tick = async () => {
      if (stop) return;
      const L = ref.current;
      try {
        const state = JSON.stringify(phoneState(L));
        const body = JSON.stringify({ after: Math.max(0, after.current), ...(state !== lastState || Math.random() < 0.15 ? { state: JSON.parse(state) } : {}) });
        const r = await fetch(`${base()}/remote/sync`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Lumen-Client': L.engine.clientId }, body });
        if (r.ok) {
          lastState = state;
          const d = (await r.json()) as { commands: { id: number; cmd: RemoteCommand }[]; last: number; passive?: boolean; remotes?: number };
          remotes = d.remotes || 0;
          // The first sync only learns where the queue is (old commands from before this window opened aren't run).
          if (after.current < 0 || d.passive) after.current = d.last;
          else for (const c of d.commands) { if (c.id > after.current) { after.current = c.id; try { runCommand(ref.current, c.cmd); } catch { /* ignore */ } } }
        }
      } catch { /* bridge offline */ }
      // Quicker while an iPad or phone is connected, so its buttons and faders feel immediate.
      timer = window.setTimeout(tick, remotes ? 60 : 250);
    };
    tick();
    return () => { stop = true; clearTimeout(timer); };
  }, [ref, base]);
}

/** More for the iPad: the loaded piece's timeline (streamed live), every piece, special effects and the outputs. */
function ipadState(L: Kinelight) {
  const prod = activeProduction(L.show);
  const tr = player.track ? findTrack(L.show, player.track.id) : null;
  const peaks = tr?.peaks || [];
  const N = Math.min(600, peaks.length), small = N ? Array.from({ length: N }, (_, i) => { let m = 0; for (let j = Math.floor((i * peaks.length) / N); j < Math.floor(((i + 1) * peaks.length) / N); j++) m = Math.max(m, peaks[j]); return Math.round(m * 100); }) : [];
  const fx = L.show.fixtures.filter((f) => f.kind === 'sfx' || !!f.sfx);
  const label = (e: TimelineEvent) => {
    if (e.kind === 'cue') { const q = L.cues.list.find((x) => x.id === e.ref); return q ? `Q${q.number}${q.name ? ' ' + q.name : ''}` : 'Cue'; }
    if (e.kind === 'look') return L.show.looks.find((l) => l.id === e.ref)?.name || 'Look';
    if (e.kind === 'blackout') return e.on ? 'Blackout' : 'Lights up';
    if (e.kind === 'fxStop') return 'Stop FX';
    if (e.kind === 'videoMap' || e.kind === 'videoWall') return `${e.kind === 'videoMap' ? 'Video map' : 'Wall'} ${Math.round((e.level ?? 1) * 100)}%`;
    if (e.kind === 'follow') return 'Tracking';
    return e.group != null ? (L.show.groups.find((g) => g.id === e.group)?.name || 'Group') : (L.show.fixtures.find((f) => f.id === e.ref)?.name || 'Device');
  };
  return {
    player: { trackId: tr?.id ?? null, time: Math.round(player.time * 1000) / 1000, playing: player.playing, hasMedia: !!player.media, duration: Math.max(player.duration || 0, tr?.duration || 0) },
    timeline: tr ? {
      id: tr.id, name: tr.name, duration: tr.duration, fps: tr.fps, bpm: tr.bpm ?? null, beatOffset: tr.beatOffset || 0, lanesOff: tr.lanesOff || [], peaks: small,
      lanes: laneInfo.map((l) => ({ kind: l.kind, label: l.label })), cueStack: !!tr.cueStack,
      // The saved detailed waveform (Media › Make waveform), which the iPad loads from the bridge.
      waveId: (tr.audio || tr.video)?.mediaId ?? null,
      // Tempo sections from Media › Analyse track (start, end, BPM, and whether there is a steady beat), for the beat grid.
      sections: ((tr.audio && L.show.beatMaps?.[tr.audio.mediaId]?.sections) || []).map((x) => ({ from: Math.round(x.from * 100) / 100, to: Math.round(x.to * 100) / 100, bpm: Math.round((x.bpm || 0) * 10) / 10, free: !!x.free, noMusic: !!x.noMusic })),
      events: tr.events.map((e) => {
        const q = e.kind === 'cue' ? L.cues.list.find((x) => x.id === e.ref) : undefined;
        const dflt = e.kind === 'blackout' ? 2 : 0;
        return { id: e.id, time: e.time, kind: e.kind, duration: e.duration ?? null, level: e.level ?? null, on: e.on ?? null, ref: e.ref ?? null, group: e.group ?? null, label: label(e),
          fadeIn: e.fadeIn ?? dflt, fadeOut: e.fadeOut ?? dflt,
          ...(q ? { cue: { fade: q.fade, fadeDown: q.fadeDown ?? null, delay: q.delay || 0, delayOut: q.delayOut ?? null } } : {}) };
      }),
    } : null,
    pieces: (prod?.acts || []).flatMap((a, ai) => a.tracks.map((t, ti) => ({ id: t.id, name: `${ai + 1}.${ti + 1} ${t.name}`, act: a.name, media: !!(t.audio || t.video) }))),
    sfx: { armed: L.sfx.armed, devices: fx.map((f) => ({ id: f.id, name: f.name, pyro: isFiring(sfxConfig(f).type), armed: L.sfx.armedIds.includes(f.id), firing: L.sfx.firingIds.includes(f.id) })) },
    sfxGroups: L.show.groups.filter((g) => g.fixtureIds.length && g.fixtureIds.every((id) => fx.some((f) => f.id === id))).map((g) => ({ id: g.id, name: g.name, ids: g.fixtureIds })),
    accent: look.look.accent, accentInk: look.ink,
    effects: L.effects.length,
    outputs: { volume: outputs.sound.volume, muted: outputs.sound.muted, brightness: outputs.screen.brightness, black: outputs.screen.black, screenOpen: outputs.screenOpen },
    trackAmount: L.show.tracking?.lightAmount ?? 1,
    hasTracking: !!L.show.tracking?.spots?.some((x) => x.fixtureIds.length),
    busk: buskSnapshot(L),
    stage: stagePlan(L),
  };
}
