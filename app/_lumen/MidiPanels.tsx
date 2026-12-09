'use client';
import { Camera, Eraser, FolderOpen, Gamepad2, Hand, MousePointerClick, Move, Pencil, RotateCcw, Save, X } from 'lucide-react';
import { appAudio, KINELIGHT, sendId } from './appAudio';
import { lightsOf, specChannelCount, specLayer, typeKey, type OverrideSpec } from './overrides';
import { homeChannels } from './home';
import { applyPalette } from './palettes';
import { caps, fixtureRoles } from './roles';
import type { Fixture, Programmer } from './types';
import { masterFaders } from './busk';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { apc, apcFrame, apcInput, apcPages, defaultLayout, FADER0, movePad, padNote, padOverride, padRgb, pageItem, SCENE0, SHIFT, TRACK0, type ApcLayout } from './apc';
import { APC_REL, clearApcLayout, loadApcLayout, saveApcLayout } from './apcFile';
import { useLumen } from './context';
import { STROBE_HZ, STROBE_MAX_HZ, STROBE_MIN_HZ } from './engine';
import { isFader, lightAttrs, midi, midiKinds, sameTarget, scopeFixtures, targetLabel, type LightAttr, type LightScope, type MidiKind, type MidiMap, type MidiTarget } from './midi';
import { houseOf } from './house';
import { PANELS } from './panels';
import { isFiring, sfxConfig } from './sfx';
import { Button } from './ui';

/** Drop-downs that choose an action: what to control, then which group / look / device / part of a light. */
export function TargetPicker({ value, onChange, buttonsOnly }: { value: MidiTarget | null; onChange: (t: MidiTarget | null) => void; buttonsOnly?: boolean }) {
  const L = useLumen();
  const v = value as (MidiTarget & { id?: number; to?: LightScope; attr?: LightAttr; fade?: number; rate?: number }) | null;
  const [kind, setKind] = useState<MidiKind>(v?.t || (buttonsOnly ? 'go' : 'grandMaster'));
  const [pick, setPick] = useState<number | ''>(v?.id ?? '');
  const [scope, setScope] = useState<LightScope>(v?.to || 'sel');
  const [attr, setAttr] = useState<LightAttr>(v?.attr || 'intensity');
  // A flash's fade out: how long the lights take to come back down when the button is let go (0 = at once).
  const [fade, setFade] = useState<number>(v?.fade || 0);
  // A strobe's speed: flashes a second.
  const [rate, setRate] = useState<number>(v?.rate || STROBE_HZ);
  // A look over the show / taking over lights, on a button: on and off with each press, or only while held.
  const [mode, setMode] = useState<'toggle' | 'hold'>((v as { mode?: 'toggle' | 'hold' } | null)?.mode || 'toggle');
  const ov = v?.t === 'override' ? v : null;
  const [over, setOver] = useState<{ groups: number[]; fixtures: number[]; spec: OverrideSpec; fade: number }>({ groups: ov?.groups || [], fixtures: ov?.fixtures || [], spec: ov?.spec || { parts: [], chans: {} }, fade: ov?.fade ?? 0.5 });
  const k = midiKinds.find((x) => x.t === kind) || midiKinds[0];
  const sfx = L.show.fixtures.filter((f) => f.kind === 'sfx' || !!f.sfx);
  const options: Record<string, [number, string][]> = {
    group: L.show.groups.map((g) => [g.id, g.name]),
    slot: Array.from({ length: 8 }, (_, i) => [i + 1, `${['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'][i]} group${L.show.groups[i] ? ' (now ' + L.show.groups[i].name + ')' : ''}`] as [number, string]),
    look: L.show.looks.filter((l) => l.showId === L.show.activeShow).map((l) => [l.id, l.name]),
    cue: L.cues.list.map((c) => [c.id, `Cue ${c.number}${c.name ? ' · ' + c.name : ''}`]),
    effect: [[0, 'All running effects'], ...L.effects.map((e) => [e.id, `${e.type} · ${e.fixtureIds.length} light${e.fixtureIds.length === 1 ? '' : 's'}`] as [number, string])],
    pyro: sfx.filter((f) => isFiring(sfxConfig(f).type)).map((f) => [f.id, `${f.fid} · ${f.name}`]),
    sfx: sfx.filter((f) => !isFiring(sfxConfig(f).type)).map((f) => [f.id, `${f.fid} · ${f.name}`]),
    busk: masterFaders.map((m, i) => [i, m.label] as [number, string]),
    buskLayer: [[0, 'Pulse'], [1, 'Chase'], [2, 'Colour'], [3, 'Pan / tilt']],
    house: houseOf(L.show).presets.map((p) => [p.id, p.name] as [number, string]),
    houseZone: houseOf(L.show).zones.map((z) => [z.id, z.name] as [number, string]),
    panel: PANELS.map((p) => [p.id, p.label] as [number, string]),
    mixFeed: appAudio.mixer.feeds.map((f) => [f.id, f.name] as [number, string]),
    mixSource: appAudio.mixer.sources.map((s) => [s.id, `${s.name}${s.kind === 'input' ? ' (input)' : ''}`] as [number, string]),
    mixSend: appAudio.mixer.feeds.flatMap((f) => [...(f.main ? [] : [[sendId(f.id, KINELIGHT), `${f.name} · Show`] as [number, string]]), ...appAudio.mixer.sources.map((s) => [sendId(f.id, s.id), `${f.name} · ${s.name}`] as [number, string])]),
  };
  // 'light': some lights and a part of them (a fader's job). 'lights': just some lights (a flash or strobe button).
  const scoped = k.pick === 'light' || k.pick === 'lights';
  const opts = k.pick && !scoped && k.pick !== 'override' ? options[k.pick] : [];
  const id = opts.some((o) => o[0] === pick) ? (pick as number) : opts[0]?.[0];
  const lights = L.show.fixtures.filter((f) => f.kind !== 'sfx');
  const inScope = scopeFixtures(L, scope);
  const attrs = lightAttrs.filter((a) => (inScope.length ? inScope : lights).some((f) => a.has(f)));
  const at = attrs.some((a) => a.attr === attr) ? attr : attrs[0]?.attr;
  // A flash: "Flash a group", "Flash lights", or a light's dimmer when it is on a button (full while held, then back to
  // the show's level). A strobe: "Strobe a group" or "Strobe lights".
  const isFlash = kind === 'groupFlash' || kind === 'lightFlash' || (k.pick === 'light' && at === 'intensity');
  const isStrobe = kind === 'groupStrobe' || kind === 'lightStrobe';
  const extra = isStrobe ? { rate } : isFlash && fade > 0 ? { fade } : {};
  const target: MidiTarget | null = k.pick === 'override' ? (over.groups.length || over.fixtures.length ? { t: 'override', groups: over.groups, ...(over.fixtures.length ? { fixtures: over.fixtures } : {}), spec: over.spec, ...(mode === 'hold' ? { mode } : {}), fade: over.fade } : null)
    : kind === 'lookFader' ? (id == null ? null : { t: 'lookFader', id, ...(mode === 'hold' ? { mode } : {}) })
    : k.pick === 'light' ? (at ? { t: 'light', to: scope, attr: at, ...extra } : null)
    : k.pick === 'lights' ? ({ t: kind, to: scope, ...extra } as MidiTarget)
    : k.pick ? (id == null ? null : ({ t: kind, id, ...extra } as MidiTarget)) : ({ t: kind } as MidiTarget);
  const key = JSON.stringify(target);
  useEffect(() => { onChange(target); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const sections = [...new Set(midiKinds.map((x) => x.section))];
  // Step by step, on screen: the section, then what in it, then its settings underneath.
  const [section, setSection] = useState<string>(k.section);
  const pickKind = (t: MidiKind) => { setKind(t); setPick(''); };
  return <>
    <div className="tp-steps">
      <div className="tp-row tp-sections" role="tablist" aria-label="What to control">
        {sections.map((sec) => <button key={sec} type="button" role="tab" aria-selected={section === sec} className={section === sec ? 'on' : ''} onClick={() => { setSection(sec); const first = midiKinds.find((x) => x.section === sec); if (first && k.section !== sec) pickKind(first.t); }}>{sec}</button>)}
      </div>
      <div className="tp-row tp-kinds" aria-label={section}>
        {midiKinds.filter((x) => x.section === section).map((x) => { const [main, sub] = x.label.split(' — '); return <button key={x.t} type="button" className={kind === x.t ? 'on' : ''} aria-pressed={kind === x.t} title={x.label} onClick={() => pickKind(x.t)}>{main}{buttonsOnly && x.fader ? ' (while held)' : ''}{sub && <small>{sub}</small>}</button>; })}
      </div>
    </div>
    {scoped ? <>
      <label><span>Lights</span>
        <select value={scope} onChange={(e) => setScope(e.target.value as LightScope)}>
          <option value="sel">Whatever is selected</option>
          {(L.show.tracking?.spots || []).some((s) => s.fixtureIds.length) && <option value="track">Tracking lights (every follow spot)</option>}
          {L.show.groups.length > 0 && <optgroup label="Groups">{L.show.groups.map((g) => <option key={g.id} value={`g${g.id}`}>{g.name}</option>)}</optgroup>}
          <optgroup label="One light">{lights.map((f) => <option key={f.id} value={`f${f.id}`}>{f.fid} · {f.name}</option>)}</optgroup>
        </select>
      </label>
      {k.pick === 'light' && <label><span>What</span>
        <select value={at ?? ''} onChange={(e) => setAttr(e.target.value as LightAttr)} disabled={!attrs.length}>
          {attrs.length ? attrs.map((a) => <option key={a.attr} value={a.attr}>{a.label}</option>) : <option>Nothing to control</option>}
        </select>
      </label>}
    </> : k.pick === 'override' ? <OverrideEditor value={over} onChange={setOver} /> : k.pick && opts.length > 0 && opts.length <= 48 ? <div className="tp-row tp-picks" aria-label="Which">
      {opts.map(([val, n]) => <button key={val} type="button" className={id === val ? 'on' : ''} aria-pressed={id === val} onClick={() => setPick(val)}>{n}</button>)}
    </div> : k.pick ? <label><span>{{ override: '', group: 'Group', slot: 'Which', look: 'Look', cue: 'Cue', effect: 'Effect', pyro: 'Device', sfx: 'Device', busk: 'Master', buskLayer: 'Layer', house: 'Preset', houseZone: 'Zone', panel: 'Part', mixFeed: 'Feed', mixSend: 'Fader', mixSource: 'Input or app', light: '', lights: '' }[k.pick]}</span>
      <select value={id ?? ''} onChange={(e) => setPick(Number(e.target.value))} disabled={!opts.length}>
        {opts.length ? opts.map(([val, n]) => <option key={val} value={val}>{n}</option>) : <option>{{ override: '', group: 'No groups yet', slot: '', look: 'No looks yet', cue: 'No cues yet', effect: 'No effects', pyro: 'No pyro patched', busk: '', buskLayer: '', sfx: 'No special effects patched', house: 'No house presets yet', houseZone: 'No house zones yet', panel: '', mixFeed: 'No feeds yet — open the Sound mixer', mixSend: 'No feeds yet — open the Sound mixer', mixSource: 'No inputs or apps yet — add them in the Sound mixer', light: '', lights: '' }[k.pick]}</option>}
      </select>
    </label> : null}
    {isFlash && (kind !== 'light' || buttonsOnly !== false) && <label className="midi-fade" title="A flash takes the lights to 100% while the button is held. When you let go they come back to the level the cue or the programmer has — at once (0), or fading down over this many seconds">
      <span>{kind !== 'light' || buttonsOnly ? 'Fade out' : 'Fade out (on a button)'}</span>
      <input type="number" min={0} max={30} step={0.1} value={fade} onChange={(e) => setFade(Math.max(0, Math.min(30, Number(e.target.value) || 0)))} aria-label="Flash fade out, in seconds" /><em>s</em>
    </label>}
    {(kind === 'lookFader' || kind === 'override') && <label className="midi-fade" title="On a fader or dial, how far it's up is how far it's in. On a button: each press puts it in or takes it out — or only while the button is held">
      <span>On a button</span>
      <select value={mode} onChange={(e) => setMode(e.target.value as 'toggle' | 'hold')}><option value="toggle">Press on, press off</option><option value="hold">Only while held</option></select>
    </label>}
    {isStrobe && <label className="midi-fade" title={`While the button is held the lights flash between 100% and dark, all together, this many times a second (${STROBE_MIN_HZ} to ${STROBE_MAX_HZ}). Let go and they are back on the level the cue or the programmer has`}>
      <span>Speed</span>
      <input type="number" min={STROBE_MIN_HZ} max={STROBE_MAX_HZ} step={1} value={rate} onChange={(e) => setRate(Math.max(STROBE_MIN_HZ, Math.min(STROBE_MAX_HZ, Math.round(Number(e.target.value)) || STROBE_HZ)))} aria-label="Strobe speed, in flashes a second" /><em>a second</em>
    </label>}
  </>;
}

/** MIDI: pick what to control, then Learn — and the list of what's mapped. */
export function MidiMapper() {
  const L = useLumen();
  useSyncExternalStore(midi.subscribe, () => midi.version, () => 0);
  const [target, setTarget] = useState<MidiTarget | null>(null);
  const learningNow = midi.learning;
  const legacyLabel = (m: MidiMap) => {
    const a = m.action || '';
    if (a === 'master') return 'Grand master';
    if (a.startsWith('group:')) return `${L.show.groups[Number(a.slice(6)) - 1]?.name || 'Group ' + a.slice(6)} fader`;
    if (a.startsWith('look:')) return `Look ${a.slice(5)}`;
    return midiKinds.find((x) => x.t === a)?.label || a;
  };
  const name = (m: MidiMap) => (m.target ? targetLabel(L, m.target) : legacyLabel(m));
  const sorted = [...midi.maps].sort((a, b) => name(a).localeCompare(name(b)));
  // Editing what a learned control does (it stays on the same control).
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<MidiTarget | null>(null);
  return (
    <div className="midi-mapper">
      <h3 className="midi-sub">Any other controller</h3>
      <div className={'midi-builder' + (learningNow ? ' learning' : '')}>
        <TargetPicker value={null} onChange={setTarget} />
        <span className="midi-type">{target && isFader(target.t) ? 'Fader / knob' : 'Button'}</span>
        {learningNow ? <Button onClick={() => midi.learn(null)}>Cancel</Button>
          : <Button disabled={!target} onClick={() => target && midi.learn(target)}><Gamepad2 size={14} />Learn</Button>}
      </div>
      {learningNow && <p className="midi-learning">Now move a fader or press a button on the controller for <b>{targetLabel(L, learningNow)}</b>.</p>}
      {target?.t.startsWith('pyro') && !learningNow && <p className="muted-note">Pyro from MIDI follows the same rules as the screen: nothing fires unless the system and that device are armed.</p>}
      <div className="midi-list">
        {sorted.length ? sorted.map((m) => {
          const n = name(m), v = midi.values.get(m.key), fader = m.target ? isFader(m.target.t) : m.action === 'master' || !!m.action?.startsWith('group:');
          const relearn = !!m.target && sameTarget(learningNow ?? undefined, m.target);
          return <div key={m.key} className={'midi-map' + (relearn ? ' learning' : '')}>
            <span title={n}>{n}</span>
            {fader ? <i className="midi-meter" aria-hidden><b style={{ width: `${Math.round((v ?? 0) * 100)}%` }} /></i> : <i className={'midi-dot' + (v ? ' on' : '')} aria-hidden />}
            <em>{relearn ? 'Move a control…' : m.label}</em>
            {m.target && <Button size="sm" variant="outline" onClick={() => { setEditing(editing === m.key ? null : m.key); setDraft(m.target!); }}><Pencil size={12} />Edit</Button>}
            {m.target && <Button size="sm" variant="outline" onClick={() => midi.learn(relearn ? null : m.target!)}>{relearn ? 'Cancel' : 'Re-learn'}</Button>}
            <button className="icon-btn" aria-label={`Remove ${n}`} onClick={() => midi.remove(m.key)}><X size={13} /></button>
            {editing === m.key && m.target && <div className="midi-edit">
              <TargetPicker key={m.key} value={m.target} onChange={setDraft} />
              <div className="button-row"><Button size="sm" disabled={!draft} onClick={() => { if (draft) midi.retarget(m.key, draft); setEditing(null); L.notify(`${m.label} now: ${draft ? targetLabel(L, draft) : ''}`); }}>Save</Button><Button size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button></div>
            </div>}
          </div>;
        }) : <p className="muted-note">Nothing learned yet.</p>}
      </div>
    </div>
  );
}

type Spot = { at: 'pad'; i: number } | { at: 'side'; i: number } | { at: 'track'; i: number } | { at: 'shift' } | { at: 'fader'; i: number };
const short = (s: string) => s.replace(/^(Group|Look|Colour|Palette) · /, '').replace(/^Go to cue /, 'Q').replace(/ fader$/, '');

/** The APC mini mk2: a live picture of its lights. Click any button or fader to change what it does (or switch to "press" to try it). */
export function ApcPanel() {
  const L = useLumen();
  const [now, setNow] = useState(0);
  const bump = () => setNow(performance.now());
  useEffect(() => { const t = setInterval(() => setNow(performance.now()), 80); return () => clearInterval(t); }, []);
  const [mode, setMode] = useState<'edit' | 'move' | 'press'>('edit');
  const [spot, setSpot] = useState<Spot | null>(null);
  const plugged = midi.devices.some((d) => /apc\s*mini/i.test(d));
  const f = apcFrame(L, now);
  const lay = apc.layout;
  const css = (c: [number, number, number]) => { const [r, g, b] = padRgb(c); const k = (x: number) => Math.round(Math.pow(x / 255, 0.6) * 255); return `rgb(${k(r)},${k(g)},${k(b)})`; };
  const note = (s: Spot) => (s.at === 'pad' ? padNote(s.i) : s.at === 'side' ? SCENE0 + s.i : s.at === 'track' ? TRACK0 + s.i : SHIFT);
  const down = (s: Spot) => { if (mode !== 'press') { if (s.at === 'track' && s.i < apcPages.length) apcInput(L, 0x90, TRACK0 + s.i, 127); if (mode === 'edit') setSpot(s); return; } if (s.at !== 'fader') apcInput(L, 0x90, note(s), 127); };
  const up = (s: Spot) => { if (mode === 'press' && s.at !== 'fader') apcInput(L, 0x80, note(s), 0); };
  // Click to change: hold a pad and let go over another to move what it does there (they swap).
  const [dragOver, setDragOver] = useState<number | null>(null);
  const padUnder = (e: PointerEvent) => { const el = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-pad]'); return el ? Number(el.dataset.pad) : null; };
  const startDrag = (from: number) => {
    const move = (e: PointerEvent) => { const t = padUnder(e); setDragOver(t != null && t !== from ? t : null); };
    const end = (e: PointerEvent) => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); setDragOver(null);
      const to = e.type === 'pointerup' ? padUnder(e) : null; if (to == null || to === from) return;
      const say = movePad(L, from, to); if (say) L.notify(say);
      if (say && !/stay where/.test(say) && mode === 'edit') setSpot({ at: 'pad', i: to });
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
  };
  const lbl = (x: MidiTarget | null | undefined) => (x ? short(targetLabel(L, x)) : '');
  const same = (a: Spot | null, b: Spot) => !!a && a.at === b.at && (a as { i?: number }).i === (b as { i?: number }).i;
  const page = apcPages.find((p) => p.id === apc.page)!;
  return (
    <div className={'apc-panel' + (apc.enabled ? '' : ' off') + (mode === 'move' ? ' moving' : '')}>
      <div className="apc-head">
        <div><strong>APC mini mk2</strong><small>{plugged ? `Plugged in · pad colours ${apc.sysex ? 'exact' : 'nearest match (allow MIDI SysEx for exact colours)'}` : 'Not plugged in — the picture still works with the mouse'}</small></div>
        <div className="apc-mode" role="group" aria-label="Clicking the picture">
          <button className={mode === 'edit' ? 'on' : ''} onClick={() => setMode('edit')}><MousePointerClick size={13} />Click to change</button>
          <button className={mode === 'move' ? 'on' : ''} onClick={() => { setMode('move'); setSpot(null); }} title="Drag a pad onto another to move it there"><Move size={13} />Move</button>
          <button className={mode === 'press' ? 'on' : ''} onClick={() => { setMode('press'); setSpot(null); }}><Hand size={13} />Click to press</button>
        </div>
        <label className="toggle-row"><input type="checkbox" checked={apc.enabled} onChange={(e) => { apc.setEnabled(e.target.checked); bump(); }} /><span><strong>Use the Kinelight layout</strong></span></label>
      </div>
      <div className="apc-body">
        <div className="apc-device" aria-label="APC mini mk2">
          <div className="apc-grid">
            {f.pads.map((c, i) => {
              const own = padOverride(apc.page, i), text = own !== undefined ? lbl(own) : pageItem(L, apc.page, i);
              const s: Spot = { at: 'pad', i };
              return <button key={i} data-pad={i} className={'apc-pad' + (same(spot, s) ? ' editing' : '') + (own !== undefined ? ' own' : '') + (dragOver === i ? ' drop' : '')} style={{ background: css(c), boxShadow: Math.max(...c) > 0.3 ? `0 0 10px ${css(c)}` : undefined, color: Math.max(...c) > 0.55 ? '#000' : '#bbb' }}
                onPointerDown={(e) => { down(s); if (mode !== 'press') { (e.target as HTMLElement).releasePointerCapture?.(e.pointerId); startDrag(i); } }} onPointerUp={() => up(s)} onPointerLeave={(e) => { if (e.buttons) up(s); }} title={text ? short(text) : `Pad ${i + 1}`}><span>{text ? short(text) : ''}</span></button>;
            })}
            {lay.side.map((x, i) => { const s: Spot = { at: 'side', i }; return <button key={i} className={'apc-side' + (f.side[i] ? ' on' : '') + (same(spot, s) ? ' editing' : '')} style={{ gridColumn: 9, gridRow: i + 1 }} onPointerDown={() => down(s)} onPointerUp={() => up(s)} title={lbl(x) || 'Nothing'}><span>{lbl(x) || '—'}</span></button>; })}
          </div>
          <div className="apc-track">
            {apcPages.map((p, i) => <button key={p.id} className={'apc-tbtn' + (f.track[i] ? ' on' : '')} onPointerDown={() => down({ at: 'track', i })} title={`Page: ${p.label}`}><span>{p.label.replace(' & levels', '')}</span></button>)}
            {lay.track.map((x, k) => { const i = apcPages.length + k, s: Spot = { at: 'track', i }; return <button key={i} className={'apc-tbtn free' + (f.track[i] ? ' on' : '') + (same(spot, s) ? ' editing' : '')} onPointerDown={() => down(s)} onPointerUp={() => up(s)} title={lbl(x) || 'Nothing — click to set'}><span>{lbl(x) || '—'}</span></button>; })}
            <button className={'apc-tbtn shift' + (f.shift ? ' on' : '') + (same(spot, { at: 'shift' }) ? ' editing' : '')} onPointerDown={() => down({ at: 'shift' })} onPointerUp={() => up({ at: 'shift' })} title="Shift"><span>{lay.shift === 'shift' ? 'Shift' : lbl(lay.shift) || '—'}</span></button>
          </div>
          <div className="apc-faders">
            {lay.faders.map((x, i) => { const s: Spot = { at: 'fader', i }; return <button key={i} className={'apc-fader' + (same(spot, s) ? ' editing' : '')} onPointerDown={() => down(s)} title={lbl(x) || 'Nothing'}><i /><span>{i === 8 ? 'Master' : ''}{lbl(x) && i !== 8 ? lbl(x).replace(/^Group fader \d+ · /, '').replace(/^Group fader /, 'G') : i === 8 && !x ? '—' : ''}</span></button>; })}
          </div>
        </div>
        <div className="apc-side-panel">
          {spot && mode === 'edit' ? <ApcEditor key={JSON.stringify(spot) + apc.page} spot={spot} close={() => setSpot(null)} onChanged={() => bump()} />
            : <div className="apc-help">
              <p><b>Page: {page.label}</b>. The first five bottom buttons choose the page: <b>User</b> (pads you set yourself), <b>Groups</b>, <b>Cues</b>, <b>Looks</b>, <b>Colours &amp; levels</b>.</p>
              <p>{mode === 'move' ? <><b>Drag a pad onto another</b> to move what it does there — they swap. Use the page buttons along the bottom to move pads on other pages.</> : mode === 'edit' ? <><b>Click any pad, button or fader</b> in the picture to change what it does — the side buttons, Shift, the faders, the last three bottom buttons, and any pad on any page. <b>Drag a pad onto another</b> to move it there (they swap).</> : <>Clicking the picture now presses the buttons, as if you were on the APC.</>}</p>
              <ul>
                <li><b>Groups</b> — pads in their group&apos;s colour, bright when selected. Hold <b>Shift</b> and press to flash: 100% while held, then back to the show&apos;s level over <input className="apc-flash-fade" type="number" min={0} max={30} step={0.1} value={lay.flashFade || 0} onChange={(e) => { const v = Math.max(0, Math.min(30, Number(e.target.value) || 0)); apc.setLayout((l) => ({ ...l, flashFade: v || undefined })); bump(); }} aria-label="Shift flash fade out, in seconds" title="How long a Shift + pad flash takes to come back down when the pad is let go (0 = at once)" /> s.</li>
                <li><b>Cues</b> — the live cue pulses on the beat, the next one is white.</li>
                <li><b>Looks</b> — in their colours. <b>Colours &amp; levels</b> — colours and palettes for the selected lights, levels along the bottom.</li>
                <li>Buttons light when what they do is on (blackout and effects blink; Tap flashes on every beat).</li>
              </ul>
              <div className="button-row">
                <Button size="sm" variant="outline" onClick={() => apc.test()} title="Every pad white, then red, green and blue — one second each">Test pads</Button>
                <Button size="sm" variant="ghost" onClick={() => { if (window.confirm('Put every APC button back to how it came?')) { apc.setLayout(() => defaultLayout()); bump(); } }}><RotateCcw size={13} />Reset the whole layout</Button>
              </div>
              <div className="apc-layout-file">
                <b>Whole layout</b>
                <div className="button-row">
                  <Button size="sm" variant="outline" onClick={async () => { L.notify(await saveApcLayout()); }} title={`Save every button, fader and pad on every page into the show folder (${APC_REL})`}><Save size={13} />Save</Button>
                  <Button size="sm" variant="outline" onClick={async (e) => { const r = await loadApcLayout(e.shiftKey); if (r.say) L.notify(r.say); }} title={`Load the layout saved in the show folder (${APC_REL}); if there isn't one, pick a layout file. Shift-click to pick a file.`}><FolderOpen size={13} />Load</Button>
                  <Button size="sm" variant="ghost" onClick={() => { if (window.confirm('Clear the whole APC layout? Every button, fader and pad you set will do nothing (the pages keep their own pads). Save it first if you want it back.')) { clearApcLayout(); setSpot(null); bump(); L.notify('APC layout cleared'); } }} title="Every button, fader and pad you set does nothing"><Eraser size={13} />Clear</Button>
                </div>
                <small>Saved in the show folder as <code>{APC_REL}</code>.</small>
              </div>
            </div>}
        </div>
      </div>
    </div>
  );
}

/** Change what one APC control does. */
function ApcEditor({ spot, close, onChanged }: { spot: Spot; close: () => void; onChanged: () => void }) {
  const L = useLumen();
  const lay = apc.layout, def = defaultLayout();
  const page = apcPages.find((p) => p.id === apc.page)!;
  const current: MidiTarget | 'shift' | null | undefined = spot.at === 'pad' ? padOverride(apc.page, spot.i) : spot.at === 'side' ? lay.side[spot.i] : spot.at === 'track' ? lay.track[spot.i - apcPages.length] : spot.at === 'fader' ? lay.faders[spot.i] : lay.shift;
  const [draft, setDraft] = useState<MidiTarget | null>(null);
  const [choice, setChoice] = useState<'own' | 'page' | 'shift' | 'none'>(spot.at === 'pad' ? (current === undefined ? (apc.page === 'user' ? 'own' : 'page') : current === null ? 'none' : 'own') : spot.at === 'shift' ? (current === 'shift' ? 'shift' : current ? 'own' : 'none') : 'own');
  if (spot.at === 'track' && spot.i < apcPages.length) return <div className="apc-editor"><div className="apc-ed-head"><strong>Bottom button {spot.i + 1}</strong><button className="icon-btn" onClick={close} aria-label="Close"><X size={13} /></button></div><p className="muted-note">Chooses the <b>{apcPages[spot.i].label}</b> page — now showing. Pick any pad to change it on this page.</p></div>;
  const title = spot.at === 'pad' ? `Pad ${Math.floor(spot.i / 8) + 1}.${(spot.i % 8) + 1} on the ${page.label} page` : spot.at === 'side' ? `Side button ${spot.i + 1}` : spot.at === 'track' ? `Bottom button ${spot.i + 1}` : spot.at === 'fader' ? (spot.i === 8 ? 'Fader 9 (master)' : `Fader ${spot.i + 1}`) : 'Shift';
  const fromPage = spot.at === 'pad' ? pageItem(L, apc.page, spot.i) : null;
  const save = () => {
    const val: MidiTarget | 'shift' | null | undefined = choice === 'own' ? draft : choice === 'shift' ? 'shift' : choice === 'page' ? undefined : null;
    apc.setLayout((l): ApcLayout => {
      if (spot.at === 'pad') { const pads = { ...(l.pads[apc.page] || {}) }; if (val === undefined) delete pads[spot.i]; else pads[spot.i] = val as MidiTarget | null; return { ...l, pads: { ...l.pads, [apc.page]: pads } }; }
      if (spot.at === 'side') return { ...l, side: l.side.map((x, i) => (i === spot.i ? (val as MidiTarget | null) : x)) };
      if (spot.at === 'track') return { ...l, track: l.track.map((x, i) => (i === spot.i - apcPages.length ? (val as MidiTarget | null) : x)) };
      if (spot.at === 'fader') return { ...l, faders: l.faders.map((x, i) => (i === spot.i ? (val as MidiTarget | null) : x)) };
      return { ...l, shift: (val ?? null) as ApcLayout['shift'] };
    });
    onChanged(); L.notify(`${title}: ${choice === 'own' && draft ? targetLabel(L, draft) : choice === 'shift' ? 'Shift' : choice === 'page' ? 'back to the page' : 'nothing'}`); close();
  };
  const reset = () => {
    apc.setLayout((l): ApcLayout => {
      if (spot.at === 'pad') { const pads = { ...(l.pads[apc.page] || {}) }; delete pads[spot.i]; return { ...l, pads: { ...l.pads, [apc.page]: pads } }; }
      if (spot.at === 'side') return { ...l, side: l.side.map((x, i) => (i === spot.i ? def.side[i] : x)) };
      if (spot.at === 'track') return { ...l, track: l.track.map((x, i) => (i === spot.i - apcPages.length ? def.track[i] : x)) };
      if (spot.at === 'fader') return { ...l, faders: l.faders.map((x, i) => (i === spot.i ? def.faders[i] : x)) };
      return { ...l, shift: def.shift };
    });
    onChanged(); close();
  };
  const curText = current === undefined ? (fromPage ? `${fromPage} (from the page)` : 'Nothing') : current === 'shift' ? 'Shift' : current ? targetLabel(L, current) : 'Nothing';
  return (
    <div className="apc-editor">
      <div className="apc-ed-head"><strong>{title}</strong><button className="icon-btn" onClick={close} aria-label="Close"><X size={13} /></button></div>
      <p className="apc-ed-now">Now: <b>{curText}</b></p>
      <div className="apc-ed-choices">
        {spot.at === 'pad' && apc.page !== 'user' && <label className="check"><input type="radio" checked={choice === 'page'} onChange={() => setChoice('page')} />What the {page.label} page puts here{fromPage ? ` (${fromPage})` : ' (nothing yet)'}</label>}
        {spot.at === 'shift' && <label className="check"><input type="radio" checked={choice === 'shift'} onChange={() => setChoice('shift')} />Work as Shift</label>}
        <label className="check"><input type="radio" checked={choice === 'own'} onChange={() => setChoice('own')} />{spot.at === 'pad' && apc.page !== 'user' ? 'Its own action instead' : 'Do this:'}</label>
        <label className="check"><input type="radio" checked={choice === 'none'} onChange={() => setChoice('none')} />Nothing</label>
      </div>
      {choice === 'own' && <div className="apc-ed-picker"><TargetPicker value={current && current !== 'shift' ? current : null} onChange={setDraft} buttonsOnly={spot.at !== 'fader'} /></div>}
      <div className="apc-ed-actions">
        <Button size="sm" onClick={save} disabled={choice === 'own' && !draft}>Save</Button>
        <Button size="sm" variant="ghost" onClick={reset}><RotateCcw size={13} />Back to how it came</Button>
      </div>
      {spot.at !== 'fader' && choice === 'own' && draft && isFader(draft.t) && <p className="muted-note">{draft.t === 'light' && draft.attr === 'intensity' ? 'On a button this is a flash: the lights go to 100% while it is held, then come back to the level the cue or the programmer has — over the fade out, if you set one. Nothing is written over the show.' : 'On a button this goes full while held and back to zero on release.'}</p>}
      {choice === 'own' && draft?.t.startsWith('pyro') && <p className="muted-note">Pyro only fires when the system and that device are armed on screen.</p>}
      {spot.at === 'fader' && <p className="muted-note">This is fader CC {FADER0 + spot.i}.</p>}
    </div>
  );
}

/** The sections a kind of light's channels are shown in, in order. */
const chanSections: { key: string; label: string }[] = [
  { key: 'dimmer', label: 'Dimmer & shutter' }, { key: 'color', label: 'Colour' }, { key: 'position', label: 'Position' },
  { key: 'gobo', label: 'Gobo & prism' }, { key: 'beam', label: 'Beam' }, { key: 'framing', label: 'Framing' }, { key: 'other', label: 'Other' },
];
function sectionOf(f: Fixture, i: number): string {
  const roles = fixtureRoles(f); let j = i; while (j > 0 && roles[j] === 'fine') j--;
  const r = roles[j];
  if (r === 'intensity' || r === 'strobe') return 'dimmer';
  if (r === 'blade' || r === 'bladeAngle') return 'framing';
  for (const part of ['color', 'position', 'gobo', 'beam'] as const) if (homeChannels(f, part).includes(i)) return part;
  return 'other';
}
/** The range a value is in, by the light's channel table ("Gobo 3", "Strobe slow → fast"). */
const rangeAt = (f: Fixture, i: number, v: number) => (f.ranges?.[i] || []).filter((r) => v >= r.d[0] && v <= r.d[1]).sort((a, b) => (a.d[1] - a.d[0]) - (b.d[1] - b.d[0]))[0];

type OverValue = { groups: number[]; fixtures: number[]; spec: OverrideSpec; fade: number };

/**
 * Take over lights: which lights (any number of groups chained together, and the selected lights), then their real
 * channels, kind of light by kind of light, with the light's own range names — tick a channel to take it over and set
 * it; saved positions and colours set them in one go. Only the channels ticked are taken; the rest stay as the show has
 * them. Framing blades are in Framing.
 */
export function OverrideEditor({ value, onChange }: { value: OverValue; onChange: (v: OverValue) => void }) {
  const L = useLumen();
  const { groups, fixtures, spec } = value;
  const lights = lightsOf(L.show, groups, fixtures);
  // Older take-overs (plain values) are shown converted to channels.
  const chans = spec.chans || {}, vdims = spec.vdims || {};
  const kinds = [...new Map(lights.map((f) => [typeKey(f), f])).values()];
  const setSpec = (patch: Partial<OverrideSpec>) => onChange({ ...value, spec: { ...spec, chans, vdims, ...patch } });
  const setChan = (k: string, i: number, v: number | null, f?: Fixture) => {
    const m = { ...(chans[k] || {}) };
    if (v == null) delete m[i]; else m[i] = Math.max(0, Math.min(255, Math.round(v)));
    // A 16-bit channel: its fine half goes with it (0).
    if (f) { const roles = fixtureRoles(f); if (roles[i + 1] === 'fine') { if (v == null) delete m[i + 1]; else m[i + 1] = 0; } }
    // A value set here is the same for every light of the kind (any per-light values for it are dropped).
    const taken = spec.taken ? Object.fromEntries(Object.entries(spec.taken).map(([id, t]) => [id, Object.fromEntries(Object.entries(t).filter(([c]) => Number(c) !== i && Number(c) !== i + 1))])) : undefined;
    setSpec({ chans: { ...chans, [k]: m }, taken });
  };
  const setVdim = (k: string, v: number | null) => { const m = { ...vdims }; if (v == null) delete m[k]; else m[k] = v; setSpec({ vdims: m }); };
  /** Put a programmer's values (a palette applied, or the lights now) into the take-over, for these channels. */
  const takeFrom = (prog: Programmer, list: Fixture[], channelsOf: (f: Fixture) => number[]) => {
    const nextChans = { ...chans }, taken: Record<number, Record<number, number>> = { ...(spec.taken || {}) };
    for (const f of list) {
      const vals = prog.levels[f.id] || f.homeValues; if (!vals) continue;
      const k = typeKey(f), idx = channelsOf(f);
      nextChans[k] = { ...(nextChans[k] || {}) }; taken[f.id] = { ...(taken[f.id] || {}) };
      for (const i of idx) { nextChans[k][i] = vals[i] ?? 0; taken[f.id][i] = vals[i] ?? 0; }
    }
    setSpec({ chans: nextChans, taken });
  };
  const palettes = L.show.palettes || [];
  const applySaved = (pal: (typeof palettes)[number], list: Fixture[]) => {
    const r = applyPalette(L.show, { levels: {}, vdim: {} }, list, pal);
    takeFrom(r.prog, list, (f) => (pal.kind === 'color' ? homeChannels(f, 'color') : pal.kind === 'position' ? homeChannels(f, 'position') : fixtureRoles(f).flatMap((ro, i) => (ro === 'zoom' || ro === 'strobe' ? [i] : []))));
    L.notify(`${pal.name} set on ${list.length} light${list.length === 1 ? '' : 's'}`);
  };
  const count = specChannelCount({ ...spec, chans, vdims });
  const [trying, setTrying] = useState(false);
  const key = 'over:editor';
  useEffect(() => { if (trying) L.engine.override(key, specLayer(L.show, lights, { ...spec, chans, vdims }), 1, 0.3); });
  useEffect(() => () => L.engine.override(key, null, 0, 0.3), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [open, setOpen] = useState<Record<string, boolean>>({});
  return <div className="ov-editor">
    <div className="ov-row"><span className="ov-h">1 · Lights</span>
      <div className="ov-chips">
        {L.show.groups.map((g) => <button key={g.id} type="button" className={'ov-chip' + (groups.includes(g.id) ? ' on' : '')} style={{ '--g': g.color } as React.CSSProperties} onClick={() => onChange({ ...value, groups: groups.includes(g.id) ? groups.filter((x) => x !== g.id) : [...groups, g.id] })}>{groups.includes(g.id) ? '✓ ' : ''}{g.name}</button>)}
        <button type="button" className={'ov-chip sel' + (fixtures.length ? ' on' : '')} title="Add the lights selected now (click again to take them off)" onClick={() => onChange({ ...value, fixtures: fixtures.length ? [] : L.selectedFixtures.map((f) => f.id) })}>{fixtures.length ? `${fixtures.length} chosen lights ✕` : '+ Selected lights'}</button>
      </div>
    </div>
    <p className="ov-note">{lights.length ? `${lights.length} light${lights.length === 1 ? '' : 's'} · ${kinds.length} kind${kinds.length === 1 ? '' : 's'} of light · ${count} channel${count === 1 ? '' : 's'} taken over` : 'Pick one or more groups — they add together'}</p>
    {kinds.length > 0 && <div className="ov-row"><span className="ov-h">2 · Channels</span>
      <div className="ov-kinds">
        {kinds.map((f0) => {
          const k = typeKey(f0), list = lights.filter((f) => typeKey(f) === k), mine = chans[k] || {};
          const inGroups = L.show.groups.filter((g) => groups.includes(g.id) && g.fixtureIds.some((id) => list.some((f) => f.id === id))).map((g) => g.name);
          const roles = fixtureRoles(f0), c = caps(f0);
          const rows = f0.channelNames.map((n, i) => ({ n, i, sec: sectionOf(f0, i) })).filter((r) => roles[r.i] !== 'fine');
          const isOpen = open[k] ?? kinds.length === 1;
          const taken = Object.keys(mine).length + (vdims[k] != null ? 1 : 0);
          return <div key={k} className={'ov-kind' + (isOpen ? ' open' : '')}>
            <button type="button" className="ov-kind-head" onClick={() => setOpen({ ...open, [k]: !isOpen })}>
              <b>{f0.model}</b><span>×{list.length}{inGroups.length ? ` · ${inGroups.join(', ')}` : ''}</span><em>{taken ? `${taken} taken` : 'nothing taken'}</em><i>{isOpen ? '▾' : '▸'}</i>
            </button>
            {isOpen && <div className="ov-chans">
              <div className="ov-kind-actions">
                <Button size="sm" variant="outline" onClick={() => { takeFrom(L.engine.current(), list, (f) => Object.keys(chans[typeKey(f)] || {}).map(Number)); L.notify('The ticked channels now hold what the lights have on stage'); }} disabled={!Object.keys(mine).length} title="The channels ticked take exactly what these lights have now (each light its own)"><Camera size={13} />Ticked channels from the stage</Button>
                <Button size="sm" variant="ghost" onClick={() => { setSpec({ chans: { ...chans, [k]: {} } }); setVdim(k, null); }} disabled={!taken}>Untick all</Button>
              </div>
              {chanSections.map((sec) => {
                const here = rows.filter((r) => r.sec === sec.key);
                const showVdim = sec.key === 'dimmer' && !c.intensity.length;
                const pals = palettes.filter((p) => (sec.key === 'color' && p.kind === 'color' && c.hasColor) || (sec.key === 'position' && p.kind === 'position' && c.hasPosition) || (sec.key === 'beam' && p.kind === 'beam'));
                if (!here.length && !showVdim) return null;
                return <div key={sec.key} className="ov-sec">
                  <h5>{sec.label}{pals.length > 0 && <span className="ov-pals">{pals.map((pl) => <button key={pl.id} type="button" title={`Set ${sec.label.toLowerCase()} from the saved ${pl.name}`} onClick={() => applySaved(pl, list)} style={pl.rgb ? { '--sw': `rgb(${pl.rgb.map((x) => Math.round(x * 255)).join(',')})` } as React.CSSProperties : undefined} className={pl.rgb ? 'sw' : ''}>{pl.name}</button>)}</span>}</h5>
                  {showVdim && <div className="ov-chan">
                    <input type="checkbox" checked={vdims[k] != null} onChange={(e) => setVdim(k, e.target.checked ? 1 : null)} />
                    <span>Dimmer <small>(no dimmer channel)</small></span>
                    <input type="range" min={0} max={1} step={0.01} value={vdims[k] ?? 1} disabled={vdims[k] == null} onChange={(e) => setVdim(k, Number(e.target.value))} />
                    <em>{vdims[k] != null ? `${Math.round(vdims[k] * 100)}%` : '—'}</em><small />
                  </div>}
                  {here.map(({ n, i }) => {
                    const on = mine[i] != null, v = mine[i] ?? f0.homeValues?.[i] ?? 0, hit = rangeAt(f0, i, v);
                    const rs = f0.ranges?.[i] || [];
                    const own = on && spec.taken && list.some((f) => spec.taken![f.id]?.[i] != null && spec.taken![f.id][i] !== mine[i]);
                    return <div key={i} className={'ov-chan' + (on ? ' on' : '')}>
                      <input type="checkbox" checked={on} onChange={(e) => setChan(k, i, e.target.checked ? v : null, f0)} aria-label={`Take ${n}`} />
                      <span title={`Channel ${i + 1}`}>{n}</span>
                      <input type="range" min={0} max={255} step={1} value={v} onChange={(e) => setChan(k, i, Number(e.target.value), f0)} />
                      <em>{own ? 'each its own' : `${v} · ${Math.round((v / 255) * 100)}%`}</em>
                      <small title={hit?.l}>{hit?.l || ''}</small>
                      {rs.length > 1 && rs.length <= 40 && on && <div className="ov-ranges">{rs.map((r, ri) => <button key={ri} type="button" className={hit === r ? 'on' : ''} title={`${r.d[0]}–${r.d[1]}`} onClick={() => setChan(k, i, Math.round((r.d[0] + r.d[1]) / 2), f0)}>{r.l}</button>)}</div>}
                    </div>;
                  })}
                </div>;
              })}
            </div>}
          </div>;
        })}
      </div>
    </div>}
    <div className="ov-row ov-actions">
      <Button size="sm" variant={trying ? 'default' : 'outline'} disabled={!lights.length || !count} onClick={() => { if (trying) L.engine.override(key, null, 0, 0.3); setTrying(!trying); }} title="Put it over the show now to see it (click again to take it off)">{trying ? 'Trying — click to stop' : 'Try it'}</Button>
      <label className="midi-fade" title="How long a button takes to put it in and take it out"><span>Button fade</span><input type="number" min={0} max={30} step={0.1} value={value.fade} onChange={(e) => onChange({ ...value, fade: Math.max(0, Math.min(30, Number(e.target.value) || 0)) })} /><em>s</em></label>
    </div>
  </div>;
}

/**
 * Map a look to whatever is touched on a MIDI controller: a fader or dial mixes the look over what's running; a button
 * fires it, puts it on and off, or holds it while pressed.
 */
export function MapLookMidi({ lookId, onClose }: { lookId: number; onClose: () => void }) {
  const L = useLumen();
  useSyncExternalStore(midi.subscribe, () => midi.version, () => 0);
  const look = L.show.looks.find((l) => l.id === lookId);
  const [btn, setBtn] = useState<'fire' | 'toggle' | 'hold'>('fire');
  const [made, setMade] = useState<string | null>(null);
  useEffect(() => {
    if (made) return;
    const button: MidiTarget = btn === 'fire' ? { t: 'look', id: lookId } : { t: 'lookFader', id: lookId, ...(btn === 'hold' ? { mode: 'hold' as const } : {}) };
    midi.learnBoth({ fader: { t: 'lookFader', id: lookId }, button, done: (m, fader) => {
      setMade(`${m.label} — ${fader ? 'push it up to mix the look over what’s running; down, and the lights are back to what they were' : btn === 'fire' ? 'press it to fire the look' : btn === 'hold' ? 'the look is over the show while it’s held' : 'press it to put the look over the show, again to take it off'}`);
      setTimeout(onClose, 2200);
    } });
    return () => { if (midi.learnAny) midi.learnBoth(null); };
  }, [btn, made, lookId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return <div className="modal-backdrop" onClick={onClose}>
    <div className="modal map-midi" role="dialog" aria-label="Map MIDI" onClick={(e) => e.stopPropagation()}>
      <button className="icon-btn map-midi-x" onClick={onClose} aria-label="Close"><X size={15} /></button>
      <Gamepad2 size={28} />
      <h3>{look?.name || 'Look'}</h3>
      {!midi.enabled ? <><p>MIDI isn’t on yet.</p><Button onClick={() => void midi.enable()}>Connect MIDI</Button>{midi.error && <p className="muted-note">{midi.error}</p>}</>
        : made ? <p className="map-midi-done">Mapped to {made}</p>
        : <><p className="map-midi-big">Move a fader, tap a button or turn a dial</p>
          <p className="muted-note">{midi.devices.length ? `Listening on ${midi.devices.join(', ')}` : 'No MIDI controller plugged in'}</p>
          <div className="map-midi-btn" role="radiogroup" aria-label="If it's a button">
            <span>If it’s a button:</span>
            {([['fire', 'Fire the look'], ['toggle', 'On / off over the show'], ['hold', 'Only while held']] as const).map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={btn === k} className={btn === k ? 'on' : ''} onClick={() => setBtn(k)}>{l}</button>)}
          </div>
          <p className="muted-note">A fader or dial always mixes the look over what’s running — down, and the lights are back to what they were.</p></>}
    </div>
  </div>;
}
