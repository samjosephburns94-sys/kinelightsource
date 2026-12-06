'use client';
import { AlertTriangle, LampCeiling, Lock, LockOpen, Plus, Save, Siren, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useLumen, usePageMenu } from './context';
import {
  freeAddress, houseBlackoutLabels, houseClashes, houseCurves, houseGo, houseOf, housePreset, houseSize, houseTypes, newZone, parseHouseRange, starterPresets, zoneColors,
  type HouseBlackout, type HouseChannel, type HouseCurve, type HousePreset, type HouseState, type HouseType, type HouseZone,
} from './house';
import type { ShowState } from './types';
import { Button, Empty, Fader, PageHead, Segmented } from './ui';

/** Re-render about ten times a second while mounted, so fades and House Full show live. */
function useHouseTick() {
  const L = useLumen();
  const [, setN] = useState(0);
  useEffect(() => { const t = setInterval(() => setN((n) => (n + 1) % 1e6), 100); return () => clearInterval(t); }, []);
  useSyncExternalStore((fn) => L.engine.house.subscribe(fn), () => L.engine.house.full, () => false);
}

/** Change the house part of the show. */
function useHouseEdit() {
  const L = useLumen();
  return (fn: (h: HouseState) => HouseState) => L.setShow((s: ShowState) => ({ ...s, house: fn(houseOf(s)) }));
}

type FadeChoice = 'auto' | '0' | '3' | '5' | '10';
const fadeSeconds = (c: FadeChoice) => (c === 'auto' ? null : Number(c));

/** The big House Full button: everything to full at once, ignoring masters, locks and blackout. Press again to go back. */
export function HouseFull({ compact }: { compact?: boolean }) {
  const L = useLumen();
  const full = useSyncExternalStore((fn) => L.engine.house.subscribe(fn), () => L.engine.house.full, () => false);
  if (!houseOf(L.show).channels.length) return null;
  return <button className={'house-full' + (full ? ' on' : '') + (compact ? ' compact' : '')} aria-pressed={full}
    onClick={() => { L.engine.house.setFull(!full); L.notify(full ? 'House Full off — house lights back where they were' : 'HOUSE FULL — every house light at full'); }}
    title="Emergency: every house light to full straight away, ignoring masters, locks and blackout. Press again to go back.">
    <Siren size={compact ? 14 : 18} />{full ? 'HOUSE FULL ON' : 'House Full'}</button>;
}

/** Preset buttons, with a progress bar on the one fading in. */
function PresetButtons({ fade, editing }: { fade: FadeChoice; editing?: boolean }) {
  const L = useLumen();
  const h = houseOf(L.show), edit = useHouseEdit();
  const last = L.engine.house.lastPreset;
  return (
    <div className="house-presets">
      {h.presets.map((p) => {
        const prog = L.engine.house.progress(p.id);
        return <div className={'house-preset' + (last?.id === p.id ? ' active' : '')} key={p.id} style={{ '--g': p.color } as React.CSSProperties}>
          <button onContextMenu={(e) => { const go = (secs: number | null) => { const n = housePreset(L.engine.house, L.setShow, L.show, p.id, secs); if (n) L.notify(`House → ${n}`); }; L.openMenu(e, p.name, [
            { label: 'Go now', run: () => go(0) }, { label: `Go over its own time (${p.fade} s)`, run: () => go(null) }, { label: 'Go over 3 s', run: () => go(3) }, { label: 'Go over 10 s', run: () => go(10) },
            'sep',
            { label: 'Record the house as it is into this preset', run: () => { edit((x) => ({ ...x, presets: x.presets.map((q) => (q.id === p.id ? { ...q, levels: Object.fromEntries(x.zones.filter((z) => !z.locked).map((z) => [z.id, z.level])) } : q)) })); L.notify(`${p.name} recorded`); } },
            { label: 'Rename…', run: () => { const n = window.prompt('Preset name', p.name); if (n?.trim()) edit((x) => ({ ...x, presets: x.presets.map((q) => (q.id === p.id ? { ...q, name: n.trim() } : q)) })); } },
            { label: 'Open House lights', run: () => L.go('house') },
          ]); }} onClick={() => { const n = housePreset(L.engine.house, L.setShow, L.show, p.id, fadeSeconds(fade)); if (n) L.notify(`House → ${n}`); }} title={`Go to ${p.name} (${fade === 'auto' ? `${p.fade} s` : `${fade} s`})`}>
            <span>{p.name}</span><small>{fade === 'auto' ? `${p.fade}s` : `${fade}s`} · {Object.keys(p.levels).length} zone{Object.keys(p.levels).length === 1 ? '' : 's'}</small>
            {prog > 0 && prog < 1 && <i className="house-preset-bar" style={{ width: `${prog * 100}%` }} />}
          </button>
          {editing && <button className="house-preset-rec" title={`Record the zones as they are now into ${p.name}`} onClick={() => { edit((x) => ({ ...x, presets: x.presets.map((q) => (q.id === p.id ? { ...q, levels: Object.fromEntries(x.zones.filter((z) => !z.locked).map((z) => [z.id, z.level])) } : q)) })); L.notify(`${p.name} updated from the zones`); }}><Save size={11} /></button>}
        </div>;
      })}
      {!h.presets.length && <span className="muted-note">No presets yet.</span>}
    </div>
  );
}

/** Zone faders and the House master. */
function ZoneFaders() {
  const L = useLumen();
  const h = houseOf(L.show), edit = useHouseEdit();
  const he = L.engine.house;
  // Redraw about 15 times a second while any zone is fading, so the live levels move in real time.
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => { if (he.moving(houseOf(L.show)) || he.full) tick((n) => n + 1); }, 66); return () => clearInterval(t); }, [he, L.show]);
  return (
    <div className="house-faders">
      <Fader label="House" sub="master" color="#fbbf24" value={h.master} onChange={(v) => edit((x) => ({ ...x, master: v }))} />
      <div className="fader-divider" />
      {h.zones.map((z) => {
        const live = he.full ? 1 : he.level(z.id);
        return <div className={'house-zone-fader' + (z.locked ? ' locked' : '')} key={z.id}>
          <Fader label={z.name} sub={`${Math.round(live * 100)}%${Math.abs(live - z.level) > 0.005 ? ` → ${Math.round(z.level * 100)}` : ''}`} color={z.color} value={live} target={z.level}
            onChange={(v) => { if (z.locked) { L.notify(`${z.name} is locked`); return; } houseGo(he, L.setShow, L.show, { [z.id]: v }, 0); }}
            onFlash={(on) => { if (on) he.flash.add(z.id); else he.flash.delete(z.id); }} />
          {/* Where the zone really is right now, moving as it fades. */}
          <span className={'house-live' + (Math.abs(live - z.level) > 0.005 ? ' moving' : '')} title={`Now ${Math.round(live * 100)}%`}><i style={{ height: `${live * 100}%`, background: z.color }} /></span>
          <button className="house-lock" onClick={() => edit((x) => ({ ...x, zones: x.zones.map((q) => (q.id === z.id ? { ...q, locked: !q.locked } : q)) }))} title={z.locked ? 'Unlock' : 'Lock — stops changes mid-show'}>{z.locked ? <Lock size={11} /> : <LockOpen size={11} />}</button>
        </div>;
      })}
      {!h.zones.length && <div className="masters-empty">Add a zone to get a fader</div>}
    </div>
  );
}

/** Control: a small House block — presets, master and House Full. */
export function HouseQuick() {
  const L = useLumen();
  useHouseTick();
  const h = houseOf(L.show), edit = useHouseEdit();
  if (!h.channels.length) return null;
  return (
    <div className="house-quick">
      <div className="looks-head"><strong>House</strong><button className="link-btn" onClick={() => L.go('house')}>Open</button></div>
      <PresetButtons fade="auto" />
      <div className="house-quick-row">
        <label>Master<input type="range" min={0} max={1} step={0.01} value={h.master} onChange={(e) => edit((x) => ({ ...x, master: Number(e.target.value) }))} /><b>{Math.round(h.master * 100)}</b></label>
        <HouseFull compact />
      </div>
    </div>
  );
}

export default function HousePage() {
  const L = useLumen();
  useHouseTick();
  const h = houseOf(L.show), edit = useHouseEdit();
  const [fade, setFade] = useState<FadeChoice>('auto');
  const clashes = useMemo(() => houseClashes(L.show), [L.show]);
  usePageMenu(() => [
    { label: L.engine.house.full ? 'House full off' : 'House full on', run: () => L.engine.house.setFull(!L.engine.house.full) },
    ...h.presets.slice(0, 8).map((p) => ({ label: `Go to ${p.name}`, run: () => housePreset(L.engine.house, L.setShow, L.show, p.id, null) })),
    'sep',
    { label: 'Add a zone', run: () => edit((x) => ({ ...x, zones: [...x.zones, newZone(x)] })) },
    { label: 'Record a preset from the zones', disabled: !h.zones.length, run: () => edit((x) => { const id = Math.max(0, ...x.presets.map((p) => p.id)) + 1; return { ...x, presets: [...x.presets, { id, name: `Preset ${x.presets.length + 1}`, color: zoneColors[id % zoneColors.length], fade: 5, levels: Object.fromEntries(x.zones.filter((z) => !z.locked).map((z) => [z.id, z.level])) }] }; }) },
  ]);

  return (
    <div className="page house-page">
      <PageHead eyebrow="HOUSE LIGHTS" title="House lights" text="The room's own lights: dimmer channels in any universe, gathered into zones you fade as one, with presets for preshow, show and interval. They ignore Blackout and the Grand Master unless a zone is set to follow them.">
        <HouseFull />
      </PageHead>

      {!h.channels.length && !h.zones.length ? <Empty icon={<LampCeiling size={20} />} title="No house lights yet" text="Add the house light channels below (for example 12 dimmers from 2.1), put them in zones like Stalls, Circle and Aisles, then make presets.">
        <Button onClick={() => edit((x) => { const zs = ['Stalls', 'Circle', 'Aisles'].reduce<HouseZone[]>((acc, n) => [...acc, newZone({ ...x, zones: acc }, n)], []); zs[2] = { ...zs[2], blackout: 'safety' }; const nx = { ...x, zones: zs }; return { ...nx, presets: starterPresets(nx) }; })}><Plus size={14} />Start with Stalls, Circle and Aisles</Button>
      </Empty> : <section className="panel house-panel house-control">
        <div className="house-control-head">
          <h2>Control</h2>
          <label className="house-fade">Fade<Segmented value={fade} onChange={setFade} options={[['auto', 'Preset / zone'], ['0', 'Snap'], ['3', '3 s'], ['5', '5 s'], ['10', '10 s']]} /></label>
        </div>
        <PresetButtons fade={fade} editing />
        <ZoneFaders />
      </section>}

      <ZonesPanel />
      <PresetsPanel />
      <AddChannels />
      <ChannelsPanel clashes={clashes} />
      <UniverseMap clashes={clashes} />
    </div>
  );
}

function ZonesPanel() {
  const L = useLumen();
  const h = houseOf(L.show), edit = useHouseEdit();
  const setZ = (id: number, p: Partial<HouseZone>) => edit((x) => ({ ...x, zones: x.zones.map((z) => (z.id === id ? { ...z, ...p } : z)) }));
  const hasColour = (z: HouseZone) => h.channels.some((c) => c.zones.includes(z.id) && (c.type === 'rgb' || c.type === 'rgbw'));
  const hasCct = (z: HouseZone) => h.channels.some((c) => c.zones.includes(z.id) && c.type === 'cct');
  const toHex = (rgb?: [number, number, number]) => '#' + (rgb || [255, 255, 255]).map((v) => v.toString(16).padStart(2, '0')).join('');
  return (
    <section className="panel house-panel">
      <div className="panel-title-row"><h2>Zones</h2><Button size="sm" variant="outline" onClick={() => edit((x) => ({ ...x, zones: [...x.zones, newZone(x)] }))}><Plus size={13} />Add zone</Button></div>
      <p className="muted-note">A zone is a set of house channels you fade as one. A channel can be in more than one zone — it takes the highest.</p>
      {h.zones.length ? <div className="table-wrap"><table className="patch-table house-table">
        <thead><tr><th>Name</th><th>Colour</th><th>Channels</th><th>Fade up</th><th>Fade down</th><th>Blackout</th><th>Safety min</th><th>Lights</th><th /></tr></thead>
        <tbody>{h.zones.map((z) => <tr key={z.id} onContextMenu={(e) => L.openMenu(e, z.name, [
          { label: 'Full', run: () => houseGo(L.engine.house, L.setShow, L.show, { [z.id]: 1 }, null) },
          { label: 'Half', run: () => houseGo(L.engine.house, L.setShow, L.show, { [z.id]: 0.5 }, null) },
          { label: 'Out', run: () => houseGo(L.engine.house, L.setShow, L.show, { [z.id]: 0 }, null) },
          { label: z.locked ? 'Unlock' : 'Lock (presets leave it alone)', run: () => setZ(z.id, { locked: !z.locked }) },
          'sep',
          ...zoneColors.slice(0, 6).map((c, k) => ({ label: `Colour ${k + 1}${z.color === c ? ' ✓' : ''}`, run: () => setZ(z.id, { color: c }) })),
          'sep',
          { label: `Delete ${z.name}`, danger: true, run: () => { if (window.confirm(`Delete the zone “${z.name}”?`)) edit((x) => ({ ...x, zones: x.zones.filter((q) => q.id !== z.id), channels: x.channels.map((c) => ({ ...c, zones: c.zones.filter((id) => id !== z.id) })), presets: x.presets.map((p) => { const l = { ...p.levels }; delete l[z.id]; return { ...p, levels: l }; }) })); } },
        ])}>
          <td><input className="cell-input name" value={z.name} onChange={(e) => setZ(z.id, { name: e.target.value })} /></td>
          <td><div className="zone-swatches">{zoneColors.map((c) => <button key={c} className={z.color === c ? 'on' : ''} style={{ background: c }} onClick={() => setZ(z.id, { color: c })} aria-label={`Colour ${c}`} />)}</div></td>
          <td className="cell-text">{h.channels.filter((c) => c.zones.includes(z.id)).length}</td>
          <td><input className="cell-input addr" type="number" min={0} step={0.5} value={z.fadeUp} onChange={(e) => setZ(z.id, { fadeUp: Math.max(0, Number(e.target.value)) })} /> s</td>
          <td><input className="cell-input addr" type="number" min={0} step={0.5} value={z.fadeDown} onChange={(e) => setZ(z.id, { fadeDown: Math.max(0, Number(e.target.value)) })} /> s</td>
          <td><select className="cell-select" value={z.blackout} onChange={(e) => setZ(z.id, { blackout: e.target.value as HouseBlackout })}>{(Object.keys(houseBlackoutLabels) as HouseBlackout[]).map((k) => <option key={k} value={k}>{houseBlackoutLabels[k]}</option>)}</select></td>
          <td>{z.blackout === 'safety' ? <><input className="cell-input addr" type="number" min={0} max={100} step={5} value={Math.round(z.safetyMin * 100)} onChange={(e) => setZ(z.id, { safetyMin: Math.max(0, Math.min(1, Number(e.target.value) / 100)) })} /> %</> : <span className="faint">—</span>}</td>
          <td>{hasColour(z) && <input type="color" className="zone-colour" value={toHex(z.rgb)} onChange={(e) => { const v = e.target.value; setZ(z.id, { rgb: [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16)) as [number, number, number] }); }} title="Colour of the RGB house lights" />}
            {hasCct(z) && <label className="zone-cct" title="Warm to cool">Warm<input type="range" min={0} max={1} step={0.01} value={z.cct ?? 0.5} onChange={(e) => setZ(z.id, { cct: Number(e.target.value) })} />Cool</label>}
            {!hasColour(z) && !hasCct(z) && <span className="faint">Dimmer</span>}</td>
          <td><button className="delete-button" aria-label={`Delete ${z.name}`} onClick={() => edit((x) => ({ ...x, zones: x.zones.filter((q) => q.id !== z.id), channels: x.channels.map((c) => ({ ...c, zones: c.zones.filter((id) => id !== z.id) })), presets: x.presets.map((p) => { const l = { ...p.levels }; delete l[z.id]; return { ...p, levels: l }; }) }))}>×</button></td>
        </tr>)}</tbody>
      </table></div> : <p className="muted-note">No zones yet.</p>}
    </section>
  );
}

function PresetsPanel() {
  const L = useLumen();
  const h = houseOf(L.show), edit = useHouseEdit();
  const setP = (id: number, p: Partial<HousePreset>) => edit((x) => ({ ...x, presets: x.presets.map((q) => (q.id === id ? { ...q, ...p } : q)) }));
  const record = () => edit((x) => {
    const id = Math.max(0, ...x.presets.map((p) => p.id)) + 1;
    return { ...x, presets: [...x.presets, { id, name: `Preset ${x.presets.length + 1}`, color: zoneColors[id % zoneColors.length], fade: 5, levels: Object.fromEntries(x.zones.filter((z) => !z.locked).map((z) => [z.id, z.level])) }] };
  });
  return (
    <section className="panel house-panel">
      <div className="panel-title-row"><h2>Presets</h2><Button size="sm" variant="outline" onClick={record} disabled={!h.zones.length}><Save size={13} />Record from the zones</Button>
        {!h.presets.length && h.zones.length > 0 && <Button size="sm" variant="ghost" onClick={() => edit((x) => ({ ...x, presets: starterPresets(x) }))}>Add Preshow, Show, Interval, Out</Button>}</div>
      <p className="muted-note">One tap sets every zone in the preset over its fade. Zones a preset leaves out stay where they are, so an “Aisles only” preset works. Put presets on a song’s timeline in the House lane.</p>
      {h.presets.length > 0 && <div className="table-wrap"><table className="patch-table house-table">
        <thead><tr><th>Name</th><th>Fade</th>{h.zones.map((z) => <th key={z.id}><i className="zone-dot" style={{ background: z.color }} />{z.name}</th>)}<th /></tr></thead>
        <tbody>{h.presets.map((p, i) => <tr key={p.id} onContextMenu={(e) => L.openMenu(e, p.name, [
          { label: 'Go', run: () => housePreset(L.engine.house, L.setShow, L.show, p.id, null) },
          { label: 'Go now (no fade)', run: () => housePreset(L.engine.house, L.setShow, L.show, p.id, 0) },
          { label: 'Record the zones as they are now into it', run: () => setP(p.id, { levels: Object.fromEntries(h.zones.filter((z) => !z.locked).map((z) => [z.id, z.level])) }) },
          'sep',
          { label: 'Move up', disabled: i === 0, run: () => edit((x) => { const a = [...x.presets]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; return { ...x, presets: a }; }) },
          { label: 'Duplicate', run: () => edit((x) => ({ ...x, presets: [...x.presets, { ...p, id: Math.max(0, ...x.presets.map((q) => q.id)) + 1, name: `${p.name} (copy)`, levels: { ...p.levels } }] })) },
          { label: `Delete ${p.name}`, danger: true, run: () => edit((x) => ({ ...x, presets: x.presets.filter((q) => q.id !== p.id) })) },
        ])}>
          <td><input className="cell-input name" value={p.name} onChange={(e) => setP(p.id, { name: e.target.value })} /></td>
          <td><input className="cell-input addr" type="number" min={0} step={0.5} value={p.fade} onChange={(e) => setP(p.id, { fade: Math.max(0, Number(e.target.value)) })} /> s</td>
          {h.zones.map((z) => { const v = p.levels[z.id]; return <td key={z.id} className="preset-cell">
            {v == null ? <button className="link-btn" onClick={() => setP(p.id, { levels: { ...p.levels, [z.id]: z.level } })} title="Include this zone">+ include</button>
              : <span className="preset-level"><input className="cell-input addr" type="number" min={0} max={100} step={5} value={Math.round(v * 100)} onChange={(e) => setP(p.id, { levels: { ...p.levels, [z.id]: Math.max(0, Math.min(1, Number(e.target.value) / 100)) } })} />%
                <button className="link-btn danger" onClick={() => { const l = { ...p.levels }; delete l[z.id]; setP(p.id, { levels: l }); }} title="Leave this zone out"><X size={11} /></button></span>}
          </td>; })}
          <td className="row-actions">
            <button className="link-btn" disabled={i === 0} onClick={() => edit((x) => { const a = [...x.presets]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; return { ...x, presets: a }; })} title="Move up">↑</button>
            <button className="delete-button" aria-label={`Delete ${p.name}`} onClick={() => edit((x) => ({ ...x, presets: x.presets.filter((q) => q.id !== p.id) }))}>×</button>
          </td>
        </tr>)}</tbody>
      </table></div>}
    </section>
  );
}

function AddChannels() {
  const L = useLumen();
  const h = houseOf(L.show), edit = useHouseEdit();
  const [universe, setUniverse] = useState(L.show.universes[0]?.id ?? 0);
  const [mode, setMode] = useState<'count' | 'range'>('count');
  const [address, setAddress] = useState(1);
  const [count, setCount] = useState(12);
  const [range, setRange] = useState('');
  const [type, setType] = useState<HouseType>('dimmer');
  const [prefix, setPrefix] = useState('House');
  const [zone, setZone] = useState<number | ''>(h.zones[0]?.id ?? '');
  const size = houseTypes[type].size;
  const addUniverse = () => {
    const id = Math.max(-1, ...L.show.universes.map((u) => u.id)) + 1, output = Math.max(-1, ...L.show.universes.map((u) => u.output)) + 1;
    L.setShow((s) => ({ ...s, universes: [...s.universes, { id, name: 'House lights', output, enabled: true }] }));
    setUniverse(id); setAddress(1); L.notify(`Universe ${id + 1} “House lights” added`);
  };
  const add = () => {
    const spots = mode === 'range' ? parseHouseRange(range, universe) : Array.from({ length: Math.max(1, Math.min(512, count)) }, (_, i) => ({ universe, address: address + i * size }));
    if (!spots) { L.notify('Type addresses like 2.1-24 or 2.101, 2.103'); return; }
    if (spots.some((p) => p.address + size - 1 > 512 || !L.show.universes.some((u) => u.id === p.universe))) { L.notify('Some of those addresses run past 512 or are in a universe that doesn’t exist'); return; }
    const base = Math.max(0, ...h.channels.map((c) => c.id)) + 1;
    const chans: HouseChannel[] = spots.map((p, i) => ({ id: base + i, name: `${prefix.trim() || 'House'} ${h.channels.filter((c) => c.name.startsWith(prefix.trim() || 'House')).length + i + 1}`, universe: p.universe, address: p.address, type, curve: type === 'dimmer' || type === 'dimmer16' ? 'square' : 'linear', min: 0, max: 1, zones: zone === '' ? [] : [zone] }));
    edit((x) => ({ ...x, channels: [...x.channels, ...chans] }));
    const clash = houseClashes({ ...L.show, house: { ...h, channels: [...h.channels, ...chans] } });
    const bad = chans.filter((c) => clash.has(c.id)).length;
    L.notify(`${chans.length} house channel${chans.length > 1 ? 's' : ''} added${bad ? ` — ${bad} clash with something already patched (shown red)` : ''}`);
    if (mode === 'count') { const nx = freeAddress({ ...L.show, house: { ...h, channels: [...h.channels, ...chans] } }, universe, size); if (nx) setAddress(nx); }
  };
  return (
    <section className="panel house-panel">
      <div className="panel-title-row"><h2>Add house channels</h2><Segmented value={mode} onChange={setMode} options={[['count', 'Start + count'], ['range', 'Type addresses']]} /></div>
      <div className="house-add">
        {mode === 'count' ? <>
          <label>Universe<select value={universe} onChange={(e) => { if (e.target.value === 'new') { addUniverse(); return; } setUniverse(Number(e.target.value)); }}>{L.show.universes.map((u, i) => <option key={u.id} value={u.id}>{i + 1} · {u.name}</option>)}<option value="new">+ New universe for the house</option></select></label>
          <label>Start address<input type="number" min={1} max={512} value={address} onChange={(e) => setAddress(Math.max(1, Math.min(512, Number(e.target.value))))} /></label>
          <button className="link-btn" onClick={() => { const a = freeAddress(L.show, universe, size * count) ?? freeAddress(L.show, universe, size); if (a) setAddress(a); else L.notify('No free space in that universe'); }}>Next free</button>
          <label>How many<input type="number" min={1} max={512} value={count} onChange={(e) => setCount(Math.max(1, Number(e.target.value)))} /></label>
        </> : <label className="house-range">Addresses<input value={range} placeholder="2.1-24, 2.101, 2.103" onChange={(e) => setRange(e.target.value)} /></label>}
        <label>Type<select value={type} onChange={(e) => setType(e.target.value as HouseType)}>{(Object.keys(houseTypes) as HouseType[]).map((k) => <option key={k} value={k}>{houseTypes[k].label}{houseTypes[k].size > 1 ? ` (${houseTypes[k].size} ch)` : ''}</option>)}</select></label>
        <label>Name<input value={prefix} onChange={(e) => setPrefix(e.target.value)} /></label>
        <label>Zone<select value={zone} onChange={(e) => setZone(e.target.value ? Number(e.target.value) : '')}><option value="">None yet</option>{h.zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}</select></label>
        <Button onClick={add}><Plus size={14} />Add</Button>
      </div>
      <p className="muted-note">{mode === 'count' ? `Adds ${count} × ${houseTypes[type].label} from ${universe + 1}.${address} to ${universe + 1}.${address + count * size - 1}.` : 'Universe.address, ranges with a dash, separated by commas. Without a universe, the one above is used.'}</p>
    </section>
  );
}

function ChannelsPanel({ clashes }: { clashes: Set<number> }) {
  const L = useLumen();
  const h = houseOf(L.show), edit = useHouseEdit();
  const [sel, setSel] = useState<number[]>([]);
  const setC = (ids: number[], p: Partial<HouseChannel>) => edit((x) => ({ ...x, channels: x.channels.map((c) => (ids.includes(c.id) ? { ...c, ...p } : c)) }));
  const targets = (id: number) => (sel.includes(id) ? sel : [id]);
  const toggleZone = (id: number, z: number) => { const c = h.channels.find((x) => x.id === id)!; const on = !c.zones.includes(z); edit((x) => ({ ...x, channels: x.channels.map((q) => (targets(id).includes(q.id) ? { ...q, zones: on ? [...new Set([...q.zones, z])] : q.zones.filter((k) => k !== z) } : q)) })); };
  const list = [...h.channels].sort((a, b) => a.universe - b.universe || a.address - b.address);
  if (!list.length) return null;
  return (
    <section className="panel house-panel">
      <div className="panel-title-row"><h2>House channels <small className="faint">{list.length}</small></h2>
        {sel.length > 0 && <span className="house-bulk">{sel.length} selected · changes apply to all of them
          <Button size="sm" variant="danger" onClick={() => { edit((x) => ({ ...x, channels: x.channels.filter((c) => !sel.includes(c.id)) })); L.notify(`${sel.length} house channels removed`); setSel([]); }}><Trash2 size={13} />Remove</Button>
          <Button size="sm" variant="ghost" onClick={() => setSel([])}>Clear</Button></span>}</div>
      {clashes.size > 0 && <div className="safety-note"><AlertTriangle size={16} /><span>{clashes.size} house channel{clashes.size > 1 ? 's share' : ' shares'} an address with a fixture or another house channel (red). The house light wins on that address — move one of them.</span></div>}
      <div className="table-wrap"><table className="patch-table house-table">
        <thead><tr><th><input type="checkbox" checked={sel.length === list.length} onChange={(e) => setSel(e.target.checked ? list.map((c) => c.id) : [])} aria-label="Select all" /></th><th>Name</th><th>Universe</th><th>Address</th><th>Type</th><th>Curve</th><th>Min</th><th>Max</th><th>Zones</th><th>Now</th><th /></tr></thead>
        <tbody>{list.map((c) => {
          const out = L.engine.house.out.get(c.id);
          return <tr key={c.id} className={(clashes.has(c.id) ? 'conflict ' : '') + (sel.includes(c.id) ? 'selected' : '')}>
            <td><input type="checkbox" checked={sel.includes(c.id)} onChange={() => setSel((s) => (s.includes(c.id) ? s.filter((x) => x !== c.id) : [...s, c.id]))} /></td>
            <td><input className="cell-input name" value={c.name} onChange={(e) => setC([c.id], { name: e.target.value })} /></td>
            <td><select className="cell-select" value={c.universe} onChange={(e) => setC(targets(c.id), { universe: Number(e.target.value) })}>{L.show.universes.map((u, i) => <option key={u.id} value={u.id}>{i + 1} · {u.name}</option>)}</select></td>
            <td><input className="cell-input addr" type="number" min={1} max={512} value={c.address} onChange={(e) => setC([c.id], { address: Math.max(1, Math.min(512, Number(e.target.value))) })} />{houseSize(c) > 1 && <span className="faint">–{c.address + houseSize(c) - 1}</span>}</td>
            <td><select className="cell-select" value={c.type} onChange={(e) => setC(targets(c.id), { type: e.target.value as HouseType })}>{(Object.keys(houseTypes) as HouseType[]).map((k) => <option key={k} value={k}>{houseTypes[k].label}</option>)}</select></td>
            <td><select className="cell-select" value={c.curve} onChange={(e) => setC(targets(c.id), { curve: e.target.value as HouseCurve })}>{(Object.keys(houseCurves) as HouseCurve[]).map((k) => <option key={k} value={k}>{houseCurves[k]}</option>)}</select></td>
            <td><input className="cell-input addr" type="number" min={0} max={100} value={Math.round(c.min * 100)} onChange={(e) => setC(targets(c.id), { min: Math.max(0, Math.min(c.max, Number(e.target.value) / 100)) })} title="Output at 0% — keeps a lamp just glowing" />%</td>
            <td><input className="cell-input addr" type="number" min={1} max={100} value={Math.round(c.max * 100)} onChange={(e) => setC(targets(c.id), { max: Math.max(c.min, Math.min(1, Number(e.target.value) / 100)) })} title="Output at 100%" />%</td>
            <td><div className="zone-chips">{h.zones.map((z) => <button key={z.id} className={c.zones.includes(z.id) ? 'on' : ''} style={{ '--g': z.color } as React.CSSProperties} onClick={() => toggleZone(c.id, z.id)}>{z.name}</button>)}{!h.zones.length && <span className="faint">Add a zone</span>}</div></td>
            <td className="cell-text mono">{out ? `${Math.round((out[0] / 255) * 100)}%` : '—'}</td>
            <td><button className="delete-button" aria-label={`Remove ${c.name}`} onClick={() => edit((x) => ({ ...x, channels: x.channels.filter((q) => q.id !== c.id) }))}>×</button></td>
          </tr>;
        })}</tbody>
      </table></div>
    </section>
  );
}

/** A universe at a glance: fixtures grey, house channels amber, clashes red. */
function UniverseMap({ clashes }: { clashes: Set<number> }) {
  const L = useLumen();
  const h = houseOf(L.show);
  const used = [...new Set(h.channels.map((c) => c.universe))];
  const [u, setU] = useState<number>(used[0] ?? L.show.universes[0]?.id ?? 0);
  if (!h.channels.length) return null;
  const cells: { kind: 'free' | 'fixture' | 'house' | 'clash'; label: string }[] = Array.from({ length: 512 }, (_, i) => ({ kind: 'free', label: `${u + 1}.${i + 1} free` }));
  for (const f of L.show.fixtures) if (f.universe === u) for (let i = 0; i < f.channels; i++) { const a = f.address - 1 + i; if (a >= 0 && a < 512) cells[a] = { kind: 'fixture', label: `${u + 1}.${a + 1} ${f.name}` }; }
  for (const c of h.channels) if (c.universe === u) for (let i = 0; i < houseSize(c); i++) { const a = c.address - 1 + i; if (a >= 0 && a < 512) cells[a] = { kind: cells[a].kind === 'free' && !clashes.has(c.id) ? 'house' : 'clash', label: `${u + 1}.${a + 1} ${c.name}` }; }
  return (
    <section className="panel house-panel">
      <div className="panel-title-row"><h2>Universe map</h2><select value={u} onChange={(e) => setU(Number(e.target.value))}>{L.show.universes.map((x, i) => <option key={x.id} value={x.id}>{i + 1} · {x.name}</option>)}</select>
        <span className="umap-key"><i className="k-fixture" />Fixtures<i className="k-house" />House<i className="k-clash" />Clash<i className="k-free" />Free</span></div>
      <div className="umap">{cells.map((c, i) => <i key={i} className={'k-' + c.kind} title={c.label} />)}</div>
    </section>
  );
}
