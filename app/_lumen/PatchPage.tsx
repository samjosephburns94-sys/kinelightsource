'use client';
import FidField from './FidField';
import { AlertTriangle, ArrowRight, Boxes, FlipVertical2, Lightbulb, Network, Plus, Radio, SlidersHorizontal, Trash2, Wand2 } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useLumen } from './context';
import { fixtureMenu } from './menus';
import { usePageMenu } from './context';
import { ImportPatchButton } from './ImportPatchDialog';
import { UniverseRouting } from './OutputSetup';
import { PyroPatchSection } from './SfxPage';
import { kindLabels } from './roles';
import { conflicts, fixtureFromProfile, nextFreeAddress, parseQuickPatch, patchProfile, searchProfiles } from './store';
import type { Fixture } from './types';
import { Button, Empty, PageHead } from './ui';

export default function PatchPage() {
  const L = useLumen();
  const { show, setShow, selection, select } = L;
  const [active, setActive] = useState(show.universes[0]?.id ?? 0);
  const [scope, setScope] = useState<'universe' | 'all'>('universe');
  const universe = show.universes.find((u) => u.id === active) || show.universes[0];
  const bad = useMemo(() => conflicts(show), [show]);
  const lights = show.fixtures.filter((f) => f.kind !== 'sfx');
  const list = (scope === 'all' ? lights : lights.filter((f) => f.universe === universe?.id)).slice().sort((a, b) => a.universe - b.universe || a.address - b.address);
  const used = show.fixtures.filter((f) => f.universe === universe?.id).reduce((n, f) => n + f.channels, 0);
  const proto = L.networkForm.protocol;
  const outLabel = (n: number) => (proto === 'sacn' ? `sACN ${n + 1}` : `Art-Net ${(n >> 8) & 127}:${(n >> 4) & 15}:${n & 15}`);
  const checked = list.filter((f) => selection.includes(f.id));

  const addUniverse = () => {
    const id = Math.max(-1, ...show.universes.map((u) => u.id)) + 1;
    const output = Math.max(-1, ...show.universes.map((u) => u.output)) + 1;
    setShow((s) => ({ ...s, universes: [...s.universes, { id, name: `Universe ${id + 1}`, output, enabled: true }] }));
    setActive(id);
    L.notify(`Universe ${id + 1} added → ${outLabel(output)}`);
  };
  const editFixture = (id: number, patch: Partial<Fixture>) => setShow((s) => ({ ...s, fixtures: s.fixtures.map((f) => (f.id === id ? { ...f, ...patch } : f)) }));
  const removeFixtures = (ids: number[]) => {
    setShow((s) => ({ ...s, fixtures: s.fixtures.filter((f) => !ids.includes(f.id)), groups: s.groups.map((g) => ({ ...g, fixtureIds: g.fixtureIds.filter((x) => !ids.includes(x)) })) }));
    select([], 'replace');
    L.notify(`${ids.length} fixture${ids.length > 1 ? 's' : ''} removed`);
  };

  // Right-click a row: the fixture menu plus patch jobs; empty space: patch jobs for the page.
  const rowMenu = (e: React.MouseEvent, f: Fixture) => {
    const many = selection.includes(f.id) && selection.length > 1 ? L.selectedFixtures : [f];
    L.openMenu(e, many.length > 1 ? `${many.length} fixtures` : f.name, [
      ...fixtureMenu(L, f),
      'sep',
      { label: 'Duplicate (next free address)', run: () => setShow((s) => {
        const end = Math.max(0, ...s.fixtures.filter((x) => x.universe === f.universe).map((x) => x.address + x.channels - 1));
        const fits = end + f.channels <= 512, uni = fits ? f.universe : f.universe + 1;
        const addr = fits ? end + 1 : 1 + Math.max(0, ...s.fixtures.filter((x) => x.universe === uni).map((x) => x.address + x.channels - 1));
        const copy = { ...JSON.parse(JSON.stringify(f)) as Fixture, id: Date.now(), fid: Math.max(0, ...s.fixtures.map((x) => x.fid)) + 1, name: `${f.name} (copy)`, universe: uni, address: addr, position: null, trussId: null };
        L.notify(`${copy.name} patched at U${uni + 1}.${addr}`);
        return { ...s, fixtures: [...s.fixtures, copy] };
      }) },
      { label: 'Re-address…', run: () => { const n = window.prompt(`DMX address for ${f.name} (1–512)`, String(f.address)); if (n && Number.isFinite(Number(n))) editFixture(f.id, { address: Math.max(1, Math.min(512, Math.round(Number(n)))) }); } },
      { label: many.length > 1 ? `Delete ${many.length} fixtures` : `Delete ${f.name}`, danger: true, run: () => { if (window.confirm(`Delete ${many.length > 1 ? `${many.length} fixtures` : f.name}? You can Undo.`)) removeFixtures(many.map((x) => x.id)); } },
    ]);
  };
  usePageMenu(() => [
    { label: 'Add fixtures from the library', run: () => L.go('library') },
    { label: 'Add a universe', run: addUniverse },
    { label: 'Select every light', run: () => select(lights.map((f) => f.id)) },
    'sep',
    { label: 'Output settings', run: () => L.go('network') },
  ]);

  return (
    <div className="page">
      <PageHead eyebrow="DMX PATCH" title="Patch" text="Type what you have and where it lives. Kinelight works out the addresses.">
        <Button variant="outline" onClick={() => L.go('network')}><Network size={15} />Output settings</Button>
        <ImportPatchButton />
        <Button onClick={() => L.go('library')}><Plus size={15} />Add from library</Button>
      </PageHead>

      <QuickPatch universe={universe?.id ?? 0} />

      <div className="stats-grid">
        <Stat icon={Radio} label="OUTPUT" value={L.outputOnline ? 'Sending' : 'Bridge offline'} note={L.outputOnline ? `${(L.networkForm.nodes || []).filter((n) => n.enabled !== false).length || 1} node${((L.networkForm.nodes || []).filter((n) => n.enabled !== false).length || 1) === 1 ? '' : 's'}` : 'Restart Kinelight'} good={L.outputOnline} />
        <Stat icon={Boxes} label="UNIVERSES" value={`${show.universes.length}`} note={show.universes.map((u) => u.name).join(', ')} />
        <Stat icon={Lightbulb} label="FIXTURES" value={`${show.fixtures.length}`} note={bad.size ? `${bad.size} address conflicts` : 'No address conflicts'} warn={bad.size > 0} />
      </div>

      <UniverseRouting />

      <div className="universe-tabs">
        {show.universes.map((u, i) => {
          const n = show.fixtures.filter((f) => f.universe === u.id);
          return <button key={u.id} className={'universe-tab ' + (u.id === universe?.id && scope === 'universe' ? 'active' : '')} onClick={() => { setActive(u.id); setScope('universe'); }}>
            <span><b className="u-num">{i + 1}</b>{u.name}{!u.enabled && <em> off</em>}</span><small>{outLabel(u.output)} · {n.length} fx · {n.reduce((s, f) => s + f.channels, 0)}/512</small>
          </button>;
        })}
        <button className={'universe-tab ' + (scope === 'all' ? 'active' : '')} onClick={() => setScope('all')}><span>All</span><small>{show.fixtures.length} fixtures</small></button>
        <button className="add-universe" onClick={addUniverse}><Plus size={14} />Universe</button>
      </div>

      <section className="panel">
        {scope === 'universe' && universe && <div className="universe-head">
          <input className="universe-name" value={universe.name} onChange={(e) => setShow((s) => ({ ...s, universes: s.universes.map((u) => (u.id === universe.id ? { ...u, name: e.target.value } : u)) }))} aria-label="Universe name" />
          <label className="inline-field">Sends to
            <input type="number" min={proto === 'sacn' ? 1 : 0} max={32767} value={proto === 'sacn' ? universe.output + 1 : universe.output} onChange={(e) => { const n = Math.max(0, Number(e.target.value) - (proto === 'sacn' ? 1 : 0)); setShow((s) => ({ ...s, universes: s.universes.map((u) => (u.id === universe.id ? { ...u, output: n } : u)) })); }} />
            <em>{outLabel(universe.output)}</em>
          </label>
          <label className="switch"><input type="checkbox" checked={universe.enabled} onChange={(e) => setShow((s) => ({ ...s, universes: s.universes.map((u) => (u.id === universe.id ? { ...u, enabled: e.target.checked } : u)) }))} /><span />Output</label>
          <Button size="sm" variant="ghost" disabled={show.universes.length < 2} title={used ? 'Move or delete its fixtures first' : 'Delete universe'} onClick={() => {
            if (show.fixtures.some((f) => f.universe === universe.id)) { L.notify('Move or delete the fixtures on this universe first'); return; }
            setShow((s) => ({ ...s, universes: s.universes.filter((u) => u.id !== universe.id) })); setActive(show.universes.find((u) => u.id !== universe.id)!.id);
          }}><Trash2 size={13} />Delete</Button>
        </div>}
        {scope === 'universe' && universe && <ChannelMap fixtures={show.fixtures.filter((f) => f.universe === universe.id)} bad={bad} selection={selection} onPick={(id, add) => select([id], add ? 'toggle' : 'replace')} />}

        {checked.length > 0 && <BulkBar key={checked.map((f) => f.id).join(',')} fixtures={checked} />}

        {list.length ? <div className="table-wrap"><table className="patch-table">
          <thead><tr>
            <th><input type="checkbox" aria-label="Select all" checked={checked.length === list.length} onChange={(e) => select(e.target.checked ? list.map((f) => f.id) : [], 'replace')} /></th>
            <th>FID</th><th>Name</th><th>Type</th><th>Mode</th><th>Universe</th><th>Address</th><th>Groups</th><th />
          </tr></thead>
          <tbody>{list.map((f) => {
            const groups = show.groups.filter((g) => g.fixtureIds.includes(f.id));
            const profile = L.allProfiles.find((p) => p.name === f.model && p.manufacturer === f.manufacturer);
            return <tr key={f.id} onDoubleClick={(e) => { if (!(e.target as HTMLElement).closest('input, select, button')) L.openFixture(f.id); }} title="Double-click to open the fixture · right-click for more" onContextMenu={(e) => rowMenu(e, f)} className={(selection.includes(f.id) ? 'checked ' : '') + (bad.has(f.id) ? 'conflict' : '')}>
              <td><input type="checkbox" aria-label={`Select ${f.name}`} checked={selection.includes(f.id)} onChange={() => select([f.id], 'toggle')} /></td>
              <td><FidField id={f.id} className="cell-input fid" /></td>
              <td><input className="cell-input name" value={f.name} onChange={(e) => editFixture(f.id, { name: e.target.value })} /></td>
              <td><div className="type-cell"><i className={'kind-dot legend-' + f.kind} /><span>{f.manufacturer} {f.model}<small>{kindLabels[f.kind]}{f.position ? '' : ' · not on stage'}</small></span></div></td>
              <td>{profile && profile.modes.length > 1 ? <select className="cell-select" value={profile.modes.findIndex((m) => m.name === f.mode)} onChange={(e) => {
                const nf = fixtureFromProfile(profile, Number(e.target.value), { id: f.id, fid: f.fid, universe: f.universe, address: f.address, name: f.name });
                editFixture(f.id, { mode: nf.mode, channels: nf.channels, channelNames: nf.channelNames, roles: nf.roles, homeValues: nf.homeValues, homeV: nf.homeV, kind: nf.kind });
              }}>{profile.modes.map((m, i) => <option key={m.name + i} value={i}>{m.name} · {m.channelNames?.length || m.channels}ch</option>)}</select> : <span className="cell-text">{/\d+\s*ch/i.test(f.mode) ? f.mode : `${f.mode} · ${f.channels}ch`}</span>}</td>
              <td><select className="cell-select" value={f.universe} onChange={(e) => editFixture(f.id, { universe: Number(e.target.value) })}>{show.universes.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></td>
              <td><div className="address-cell"><input className="cell-input addr" type="number" min={1} max={512} value={f.address} onChange={(e) => editFixture(f.id, { address: Number(e.target.value) })} /><small>–{f.address + f.channels - 1}</small>{bad.has(f.id) && <AlertTriangle size={13} className="warn" />}</div></td>
              <td><div className="group-chips">{groups.map((g) => <span key={g.id} style={{ '--g': g.color } as React.CSSProperties}>{g.name}</span>)}</div></td>
              <td><div className="row-actions">
                <button className="live-button" title="Channels, flips and details" onClick={() => L.openFixture(f.id)}><FlipVertical2 size={13} />Open{(f.invertPan || f.invertTilt || Object.keys(f.out || {}).length > 0) && <span className="fix-badge">FLIP</span>}</button>
                <button className="live-button" onClick={() => { select([f.id], 'replace'); L.go('control'); }}><SlidersHorizontal size={13} />Control</button>
                <button className="delete-button" aria-label={`Remove ${f.name}`} onClick={() => removeFixtures([f.id])}><Trash2 size={14} /></button>
              </div></td>
            </tr>;
          })}</tbody>
        </table></div> : <Empty icon={<Lightbulb size={20} />} title="No fixtures here yet" text="Type in the quick patch box above, or add from the library."><Button onClick={() => L.go('library')}><Plus size={14} />Open library</Button></Empty>}
      </section>

      <PyroPatchSection />
    </div>
  );
}

function Stat({ icon: Icon, label, value, note, good, warn }: { icon: typeof Radio; label: string; value: string; note: string; good?: boolean; warn?: boolean }) {
  return <div className={'stat-card' + (warn ? ' warn' : '') + (good ? ' good' : '')}><div className="stat-icon"><Icon size={18} /></div><div><span>{label}</span><strong>{value}</strong><small>{note}</small></div></div>;
}

function ChannelMap({ fixtures, bad, selection, onPick }: { fixtures: Fixture[]; bad: Set<number>; selection: number[]; onPick: (id: number, add: boolean) => void }) {
  const used = fixtures.reduce((n, f) => n + f.channels, 0);
  return (
    <div className="address-map">
      <div className="map-labels"><span>Channel map</span><span>{used} used · {Math.max(0, 512 - used)} free</span></div>
      <div className="map-track">
        {fixtures.map((f) => <button key={f.id} title={`${f.fid} ${f.name} · ${f.address}–${f.address + f.channels - 1}`} className={'fixture-block' + (bad.has(f.id) ? ' conflict' : '') + (selection.includes(f.id) ? ' selected' : '')} style={{ left: `${((f.address - 1) / 512) * 100}%`, width: `${(f.channels / 512) * 100}%`, '--c': f.color } as React.CSSProperties} onClick={(e) => onPick(f.id, e.shiftKey || e.metaKey)} />)}
      </div>
      <div className="map-scale"><span>1</span><span>128</span><span>256</span><span>384</span><span>512</span></div>
    </div>
  );
}

function BulkBar({ fixtures }: { fixtures: Fixture[] }) {
  const L = useLumen();
  const { show, setShow } = L;
  const ids = fixtures.map((f) => f.id);
  const [start, setStart] = useState(fixtures[0].address);
  const [fidStart, setFidStart] = useState(fixtures[0].fid);
  const sorted = [...fixtures].sort((a, b) => a.universe - b.universe || a.address - b.address || a.fid - b.fid);
  const readdress = () => {
    let a = start;
    const map = new Map<number, number>();
    for (const f of sorted) { map.set(f.id, a); a += f.channels; }
    if (a - 1 > 512) { L.notify(`That runs to channel ${a - 1}, past 512`); return; }
    setShow((s) => ({ ...s, fixtures: s.fixtures.map((f) => (map.has(f.id) ? { ...f, address: map.get(f.id)! } : f)) }));
    L.notify(`${fixtures.length} fixtures addressed ${start}–${a - 1}`);
  };
  const renumber = () => {
    const map = new Map(sorted.map((f, i) => [f.id, fidStart + i]));
    setShow((s) => ({ ...s, fixtures: s.fixtures.map((f) => (map.has(f.id) ? { ...f, fid: map.get(f.id)! } : f)) }));
    L.notify(`Numbered ${fidStart}–${fidStart + fixtures.length - 1}`);
  };
  return (
    <div className="bulk-bar">
      <strong>{fixtures.length} selected</strong>
      <label>Address from <input type="number" min={1} max={512} value={start} onChange={(e) => setStart(Number(e.target.value))} /><button onClick={readdress}>Apply</button></label>
      <label>Number from <input type="number" min={1} value={fidStart} onChange={(e) => setFidStart(Number(e.target.value))} /><button onClick={renumber}>Apply</button></label>
      <label>Universe <select value="" onChange={(e) => {
        const u = Number(e.target.value); const size = fixtures.reduce((n, f) => n + f.channels, 0);
        const base = nextFreeAddress(show, u, size, ids);
        if (base == null) { L.notify('Not enough free channels in that universe'); return; }
        let a = base; const map = new Map<number, number>(); for (const f of sorted) { map.set(f.id, a); a += f.channels; }
        setShow((s) => ({ ...s, fixtures: s.fixtures.map((f) => (map.has(f.id) ? { ...f, universe: u, address: map.get(f.id)! } : f)) }));
        L.notify(`Moved to ${show.universes.find((x) => x.id === u)?.name} from ${base}`);
      }}><option value="" disabled>Move to…</option>{show.universes.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
      <label>Group <select value="" onChange={(e) => {
        const g = Number(e.target.value);
        setShow((s) => ({ ...s, groups: s.groups.map((x) => (x.id === g ? { ...x, fixtureIds: [...x.fixtureIds, ...ids.filter((i) => !x.fixtureIds.includes(i))] } : x)) }));
        L.notify(`Added to ${show.groups.find((x) => x.id === g)?.name}`);
      }}><option value="" disabled>Add to…</option>{show.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
      <button className="danger" onClick={() => { setShow((s) => ({ ...s, fixtures: s.fixtures.filter((f) => !ids.includes(f.id)), groups: s.groups.map((g) => ({ ...g, fixtureIds: g.fixtureIds.filter((x) => !ids.includes(x)) })) })); L.select([], 'replace'); L.notify(`${ids.length} removed`); }}><Trash2 size={13} />Delete</button>
    </div>
  );
}

function QuickPatch({ universe }: { universe: number }) {
  const L = useLumen();
  const [text, setText] = useState('');
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const parsed = parseQuickPatch(text);
  const matches = useMemo(() => (parsed && parsed.search.length > 1 ? searchProfiles(L.allProfiles, parsed.search, 'All brands', 6) : []), [parsed?.search, L.allProfiles]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = matches[Math.min(index, matches.length - 1)];
  const targetU = parsed?.universe ?? universe;
  const mode = pick?.modes[0];
  const size = (mode?.channelNames?.length || mode?.channels || 0) * (parsed?.quantity || 1);
  const auto = pick ? nextFreeAddress(L.show, targetU, size) : null;
  const address = parsed?.address ?? auto;

  const commit = (chosen = pick) => {
    if (!chosen || !parsed) return;
    const pick = chosen;
    const mode = pick.modes[0];
    const size = (mode?.channelNames?.length || mode?.channels || 0) * parsed.quantity;
    const address = parsed.address ?? nextFreeAddress(L.show, targetU, size);
    if (!L.show.universes.some((u) => u.id === targetU)) { L.notify(`Universe ${targetU + 1} doesn't exist yet — add it first`); return; }
    if (address == null) { L.notify('Not enough free channels in that universe'); return; }
    const r = patchProfile(L.show, pick, 0, { quantity: parsed.quantity, universe: targetU, address });
    if ('error' in r) { L.notify(r.error); return; }
    L.setShow(() => r.show);
    L.select(r.added.map((f) => f.id), 'replace');
    L.notify(`${parsed.quantity} × ${pick.name} → U${targetU + 1}.${address} · FID ${r.added[0].fid}${r.added.length > 1 ? `–${r.added.at(-1)!.fid}` : ''}`);
    setText(''); setIndex(0);
  };

  return (
    <div className="quick-patch">
      <Wand2 size={18} />
      <div className="qp-input">
        <input ref={input} value={text} onChange={(e) => { setText(e.target.value); setIndex(0); }} placeholder="Quick patch — e.g.  6 x rgbw par   or   4 mac aura @ 1.101"
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setIndex((i) => Math.min(matches.length - 1, i + 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setIndex((i) => Math.max(0, i - 1)); }
            if (e.key === 'Enter') commit();
            if (e.key === 'Escape') setText('');
          }} />
        {text && matches.length > 0 && <div className="qp-suggest">
          {matches.map((p, i) => <button key={p.manufacturerKey + p.fixtureKey} className={i === index ? 'active' : ''} onMouseEnter={() => setIndex(i)} onClick={() => commit(p)}>
            <strong>{p.name}</strong><small>{p.manufacturer} · {p.modes[0]?.name} ({p.modes[0]?.channelNames?.length || p.modes[0]?.channels}ch){p.modes.length > 1 ? ` · +${p.modes.length - 1} modes` : ''}</small>
          </button>)}
          <div className="qp-preview">
            {pick && <>Enter patches <b>{parsed?.quantity} × {pick.name}</b> to <b>U{targetU + 1}.{address ?? '—'}</b> <ArrowRight size={12} /> {size} channels</>}
            <button onClick={() => pick && L.openPatch(pick, { quantity: parsed?.quantity, universe: targetU, address: address ?? undefined })}>More options…</button>
          </div>
        </div>}
        {text && parsed && parsed.search.length > 1 && !matches.length && <div className="qp-suggest"><div className="qp-preview">No profile matches “{parsed.search}”. <button onClick={() => L.openProfileBuilder(null)}>Create a profile</button></div></div>}
      </div>
      <kbd>↵</kbd>
    </div>
  );
}
