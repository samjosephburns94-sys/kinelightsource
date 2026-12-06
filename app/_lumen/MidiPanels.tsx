'use client';
import { Camera, Eraser, FolderOpen, Gamepad2, Hand, MousePointerClick, Pencil, RotateCcw, Save, X } from 'lucide-react';
import { beamKeys, lightsOf, overParts, specLayer, takeFromStage, type OverPart, type OverrideSpec } from './overrides';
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
  const [over, setOver] = useState<{ groups: number[]; fixtures: number[]; spec: OverrideSpec; fade: number }>({ groups: ov?.groups || [], fixtures: ov?.fixtures || [], spec: ov?.spec || { parts: ['colour'], colour: '#ff0000' }, fade: ov?.fade ?? 0.5 });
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
  return <>
    <label><span>Control</span>
      <select value={kind} onChange={(e) => { setKind(e.target.value as MidiKind); setPick(''); }}>
        {sections.map((s) => <optgroup key={s} label={s}>{midiKinds.filter((x) => x.section === s).map((x) => <option key={x.t} value={x.t}>{x.label}{buttonsOnly && x.fader ? ' (while held)' : ''}</option>)}</optgroup>)}
      </select>
    </label>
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
    </> : k.pick === 'override' ? <OverrideEditor value={over} onChange={setOver} /> : k.pick ? <label><span>{{ override: '', group: 'Group', slot: 'Which', look: 'Look', cue: 'Cue', effect: 'Effect', pyro: 'Device', sfx: 'Device', busk: 'Master', buskLayer: 'Layer', house: 'Preset', houseZone: 'Zone', panel: 'Part', light: '', lights: '' }[k.pick]}</span>
      <select value={id ?? ''} onChange={(e) => setPick(Number(e.target.value))} disabled={!opts.length}>
        {opts.length ? opts.map(([val, n]) => <option key={val} value={val}>{n}</option>) : <option>{{ override: '', group: 'No groups yet', slot: '', look: 'No looks yet', cue: 'No cues yet', effect: 'No effects', pyro: 'No pyro patched', busk: '', buskLayer: '', sfx: 'No special effects patched', house: 'No house presets yet', houseZone: 'No house zones yet', panel: '', light: '', lights: '' }[k.pick]}</option>}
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
  const [mode, setMode] = useState<'edit' | 'press'>('edit');
  const [spot, setSpot] = useState<Spot | null>(null);
  const plugged = midi.devices.some((d) => /apc\s*mini/i.test(d));
  const f = apcFrame(L, now);
  const lay = apc.layout;
  const css = (c: [number, number, number]) => { const [r, g, b] = padRgb(c); const k = (x: number) => Math.round(Math.pow(x / 255, 0.6) * 255); return `rgb(${k(r)},${k(g)},${k(b)})`; };
  const note = (s: Spot) => (s.at === 'pad' ? padNote(s.i) : s.at === 'side' ? SCENE0 + s.i : s.at === 'track' ? TRACK0 + s.i : SHIFT);
  const down = (s: Spot) => { if (mode === 'edit') { if (s.at === 'track' && s.i < apcPages.length) apcInput(L, 0x90, TRACK0 + s.i, 127); setSpot(s); return; } if (s.at !== 'fader') apcInput(L, 0x90, note(s), 127); };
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
      if (say && !/stay where/.test(say)) setSpot({ at: 'pad', i: to });
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
  };
  const lbl = (x: MidiTarget | null | undefined) => (x ? short(targetLabel(L, x)) : '');
  const same = (a: Spot | null, b: Spot) => !!a && a.at === b.at && (a as { i?: number }).i === (b as { i?: number }).i;
  const page = apcPages.find((p) => p.id === apc.page)!;
  return (
    <div className={'apc-panel' + (apc.enabled ? '' : ' off')}>
      <div className="apc-head">
        <div><strong>APC mini mk2</strong><small>{plugged ? `Plugged in · pad colours ${apc.sysex ? 'exact' : 'nearest match (allow MIDI SysEx for exact colours)'}` : 'Not plugged in — the picture still works with the mouse'}</small></div>
        <div className="apc-mode" role="group" aria-label="Clicking the picture">
          <button className={mode === 'edit' ? 'on' : ''} onClick={() => setMode('edit')}><MousePointerClick size={13} />Click to change</button>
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
                onPointerDown={(e) => { down(s); if (mode === 'edit') { (e.target as HTMLElement).releasePointerCapture?.(e.pointerId); startDrag(i); } }} onPointerUp={() => up(s)} onPointerLeave={(e) => { if (e.buttons) up(s); }} title={text ? short(text) : `Pad ${i + 1}`}><span>{text ? short(text) : ''}</span></button>;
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
              <p>{mode === 'edit' ? <><b>Click any pad, button or fader</b> in the picture to change what it does — the side buttons, Shift, the faders, the last three bottom buttons, and any pad on any page. <b>Drag a pad onto another</b> to move it there (they swap).</> : <>Clicking the picture now presses the buttons, as if you were on the APC.</>}</p>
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

/**
 * Take over lights: which lights (any number of groups, and the selected lights), which parts of them, and what to
 * set those parts to. Only the parts ticked are taken; everything else stays as the show has it.
 */
export function OverrideEditor({ value, onChange }: { value: { groups: number[]; fixtures: number[]; spec: OverrideSpec; fade: number }; onChange: (v: { groups: number[]; fixtures: number[]; spec: OverrideSpec; fade: number }) => void }) {
  const L = useLumen();
  const { groups, fixtures, spec } = value;
  const set = (patch: Partial<OverrideSpec>) => onChange({ ...value, spec: { ...spec, ...patch } });
  const lights = lightsOf(L.show, groups, fixtures);
  const has = (p: OverPart) => spec.parts.includes(p);
  const togglePart = (p: OverPart) => set({ parts: has(p) ? spec.parts.filter((x) => x !== p) : [...spec.parts, p], taken: undefined });
  const pct = (x?: number) => Math.round((x ?? 0) * 100);
  const [trying, setTrying] = useState(false);
  const key = 'over:editor';
  useEffect(() => { if (trying) L.engine.override(key, specLayer(L.show, lights, spec), 1, 0.3); }); // follows each change while trying
  useEffect(() => () => L.engine.override(key, null, 0, 0.3), []); // eslint-disable-line react-hooks/exhaustive-deps
  const slider = (label: string, k: 'dimmer' | 'pan' | 'tilt' | (typeof beamKeys)[number], optional = false) => {
    const on = spec[k] != null;
    return <label className="ov-slider" key={k}>
      {optional ? <input type="checkbox" checked={on} onChange={(e) => set({ [k]: e.target.checked ? 0.5 : undefined, taken: undefined })} /> : null}
      <span>{label}</span>
      <input type="range" min={0} max={1} step={0.01} value={spec[k] ?? (k === 'dimmer' ? 1 : 0.5)} disabled={optional && !on} onChange={(e) => set({ [k]: Number(e.target.value), taken: undefined })} />
      <em>{on || !optional ? `${pct(spec[k] ?? (k === 'dimmer' ? 1 : 0.5))}%` : '—'}</em>
    </label>;
  };
  return <div className="ov-editor">
    <div className="ov-row"><span className="ov-h">Lights</span>
      <div className="ov-chips">
        {L.show.groups.map((g) => <button key={g.id} type="button" className={'ov-chip' + (groups.includes(g.id) ? ' on' : '')} style={{ '--g': g.color } as React.CSSProperties} onClick={() => onChange({ ...value, groups: groups.includes(g.id) ? groups.filter((x) => x !== g.id) : [...groups, g.id], spec: { ...spec, taken: undefined } })}>{g.name}</button>)}
        <button type="button" className={'ov-chip sel' + (fixtures.length ? ' on' : '')} title="Add the lights selected now (click again to take them off)" onClick={() => onChange({ ...value, fixtures: fixtures.length ? [] : L.selectedFixtures.map((f) => f.id), spec: { ...spec, taken: undefined } })}>{fixtures.length ? `${fixtures.length} chosen lights ✕` : '+ Selected lights'}</button>
      </div>
    </div>
    <p className="ov-note">{lights.length ? `${lights.length} light${lights.length === 1 ? '' : 's'}` : 'Pick one or more groups (they add together)'}</p>
    <div className="ov-row"><span className="ov-h">Take over</span>
      <div className="ov-chips">{overParts.map((o) => <button key={o.part} type="button" className={'ov-chip part' + (has(o.part) ? ' on' : '')} onClick={() => togglePart(o.part)}>{has(o.part) ? '✓ ' : ''}{o.label}</button>)}</div>
    </div>
    {spec.taken ? <p className="ov-note">Set to exactly how {Object.keys(spec.taken).length} lights were when taken. <button type="button" className="link-btn" onClick={() => set({ taken: undefined })}>Use the values below instead</button></p> : <div className="ov-values">
      {has('dimmer') && slider('Dimmer', 'dimmer')}
      {has('colour') && <label className="ov-slider"><span>Colour</span><input type="color" value={spec.colour || '#ffffff'} onChange={(e) => set({ colour: e.target.value, taken: undefined })} /></label>}
      {has('position') && <>{slider('Pan', 'pan', true)}{slider('Tilt', 'tilt', true)}</>}
      {has('beam') && beamKeys.map((b) => slider(b[0].toUpperCase() + b.slice(1), b, true))}
      {has('gobo') && <p className="ov-note">Gobos: set them on the lights, then Take.</p>}
    </div>}
    <div className="ov-row ov-actions">
      <Button size="sm" variant="outline" disabled={!lights.length || !spec.parts.length} onClick={() => { set({ taken: takeFromStage(lights, spec.parts, L.engine.current()) }); L.notify('Taken from the lights as they are now'); }} title="Use exactly what these lights have now, for the parts ticked"><Camera size={13} />Take from the lights now</Button>
      <Button size="sm" variant={trying ? 'default' : 'outline'} disabled={!lights.length || !spec.parts.length} onClick={() => { if (trying) L.engine.override(key, null, 0, 0.3); setTrying(!trying); }} title="Put it over the show now to see it (click again to take it off)">{trying ? 'Trying — click to stop' : 'Try it'}</Button>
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
