'use client';
import { byColour } from './colourSort';
import { ArrowDown, ArrowUp, Plus, Search, SlidersHorizontal, Sparkles, Trash2, Users, X } from 'lucide-react';
import { Fragment, useState } from 'react';
import { useLumen, usePageMenu } from './context';
import { groupMenu } from './menus';
import { kindLabels } from './roles';
import { groupColors } from './store';
import type { Group } from './types';
import { Button, Empty, PageHead, Slider } from './ui';

export default function GroupsPage() {
  const L = useLumen();
  const { show, setShow, selection } = L;
  const [editing, setEditing] = useState<number | null>(show.groups[0]?.id ?? null);

  const create = (name: string, ids: number[]) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setShow((s) => ({ ...s, groups: [...s.groups, { id, name, color: groupColors[s.groups.length % groupColors.length], fixtureIds: ids, master: 1 }] }));
    setEditing(id);
    L.notify(`${name} created${ids.length ? ` with ${ids.length} fixtures` : ''}`);
  };
  const update = (id: number, patch: Partial<Group>) => setShow((s) => ({ ...s, groups: s.groups.map((g) => (g.id === id ? { ...g, ...patch } : g)) }));

  const names = new Set(show.groups.map((g) => g.name.toLowerCase()));
  const suggestions: [string, number[]][] = [];
  const plural: Record<string, string> = { mover: 'All movers', wash: 'All washes', par: 'All pars', bar: 'All LED bars', strobe: 'All strobes', dimmer: 'All dimmers', sfx: 'All pyro & SFX', other: 'All other' };
  for (const kind of Object.keys(kindLabels) as (keyof typeof kindLabels)[]) {
    const ids = show.fixtures.filter((f) => f.kind === kind).map((f) => f.id);
    if (ids.length > 1) suggestions.push([plural[kind], ids]);
  }
  for (const t of show.trusses) {
    const ids = show.fixtures.filter((f) => f.trussId === t.id).sort((a, b) => a.position!.x - b.position!.x).map((f) => f.id);
    if (ids.length > 1) suggestions.push([`${t.name} truss`, ids]);
  }
  const floor = show.fixtures.filter((f) => f.position && f.hang === 'up').map((f) => f.id);
  if (floor.length > 1) suggestions.push(['Floor', floor]);
  if (selection.length > 3) {
    suggestions.push(['Odd (selection)', selection.filter((_, i) => i % 2 === 0)]);
    suggestions.push(['Even (selection)', selection.filter((_, i) => i % 2 === 1)]);
  }
  const fresh = suggestions.filter(([n]) => !names.has(n.toLowerCase())).slice(0, 8);

  usePageMenu(() => [
    { label: L.selection.length ? `New group from the ${L.selection.length} selected` : 'New group from the selection', disabled: !L.selection.length, run: () => create(`Group ${show.groups.length + 1}`, [...L.selection]) },
    { label: 'New empty group', run: () => create(`Group ${show.groups.length + 1}`, []) },
  ]);
  return (
    <div className="page">
      <PageHead eyebrow="ORGANISE" title="Groups" text="Groups are how you run the show: each one gets a tile to select it and a master fader on the Control screen.">
        <Button variant="outline" disabled={!selection.length} onClick={() => create(`Group ${show.groups.length + 1}`, [...selection])}><Users size={15} />From selection{selection.length ? ` (${selection.length})` : ''}</Button>
        <Button onClick={() => create(`Group ${show.groups.length + 1}`, [])}><Plus size={15} />New group</Button>
      </PageHead>

      {fresh.length > 0 && <div className="suggest-bar"><Sparkles size={15} /><span>Quick groups</span>{fresh.map(([n, ids]) => <button key={n} onClick={() => create(n, ids)}>{n}<small>{ids.length}</small></button>)}</div>}

      {!show.groups.length ? <Empty icon={<Users size={20} />} title="No groups yet" text="Use a quick group above, or select lights on the stage and press “From selection”." /> :
        <div className="groups-layout">
          <div className="group-list">{[...show.groups].sort(byColour).map((g, k, arr) => (<Fragment key={g.id}>{(k === 0 || arr[k - 1].color.toLowerCase() !== g.color.toLowerCase()) && <div className="group-colour-head named" style={{ '--g': g.color } as React.CSSProperties}><i /><input value={show.colourNames?.[g.color.toLowerCase()] || ''} placeholder="Name this colour" aria-label="Name of this colour group" onChange={(e) => { const k = g.color.toLowerCase(), v = e.target.value; setShow((s) => { const m = { ...(s.colourNames || {}) }; if (v) m[k] = v; else delete m[k]; return { ...s, colourNames: m }; }); }} /></div>}
            <button className={'group-row' + (editing === g.id ? ' active' : '')} onContextMenu={(e) => L.openMenu(e, g.name, groupMenu(L, g))} style={{ '--g': g.color } as React.CSSProperties} onClick={() => setEditing(g.id)}>
              <i /><span><strong>{g.name}</strong><small>{g.fixtureIds.length} fixtures · master {Math.round(g.master * 100)}%</small></span>
            </button></Fragment>
          ))}</div>
          {show.groups.filter((g) => g.id === editing).map((g) => <GroupEditor key={g.id} g={g} update={(p) => update(g.id, p)} remove={() => { setShow((s) => ({ ...s, groups: s.groups.filter((x) => x.id !== g.id) })); setEditing(null); }} />)}
          {editing == null && <div className="group-editor placeholder"><p>Pick a group to edit it.</p></div>}
        </div>}
    </div>
  );
}

function GroupEditor({ g, update, remove }: { g: Group; update: (p: Partial<Group>) => void; remove: () => void }) {
  const L = useLumen();
  const [q, setQ] = useState('');
  const [showGrouped, setShowGrouped] = useState(false);
  const members = g.fixtureIds.map((id) => L.show.fixtures.find((f) => f.id === id)).filter(Boolean) as typeof L.show.fixtures;
  // Fixtures already in this group never show here; ones in other groups are hidden unless asked for.
  const inOther = new Map<number, string>();
  for (const o of L.show.groups) if (o.id !== g.id) for (const id of o.fixtureIds) if (!inOther.has(id)) inOther.set(id, o.color);
  const matching = L.show.fixtures.filter((f) => !g.fixtureIds.includes(f.id) && `${f.fid} ${f.name} ${f.model} ${kindLabels[f.kind]}`.toLowerCase().includes(q.toLowerCase()));
  const candidates = showGrouped ? matching : matching.filter((f) => !inOther.has(f.id));
  const hidden = matching.length - candidates.length;
  const move = (i: number, d: number) => { const ids = [...g.fixtureIds]; const j = i + d; if (j < 0 || j >= ids.length) return; [ids[i], ids[j]] = [ids[j], ids[i]]; update({ fixtureIds: ids }); };
  return (
    <section className="group-editor" style={{ '--g': g.color } as React.CSSProperties}>
      <div className="ge-head">
        <input className="ge-name" value={g.name} onChange={(e) => update({ name: e.target.value })} aria-label="Group name" />
        <Button size="sm" onClick={() => { L.select(g.fixtureIds, 'replace'); L.go('control'); }}><SlidersHorizontal size={13} />Control</Button>
        <Button size="sm" variant="ghost" onClick={remove}><Trash2 size={13} />Delete</Button>
      </div>
      <div className="ge-colors">{groupColors.map((c) => <button key={c} aria-label={`Colour ${c}`} className={c === g.color ? 'active' : ''} style={{ background: c }} onClick={() => update({ color: c })} />)}</div>
      <Slider label="Master" value={g.master} onChange={(v) => update({ master: v })} display={`${Math.round(g.master * 100)}%`} accent={g.color} />
      <div className="ge-cols">
        <div>
          <h3>In this group <em>{members.length}</em></h3>
          <p className="muted-note">Order matters: fans and effects run first → last.</p>
          <div className="member-list">{members.map((f, i) => (
            <div className="member" key={f.id}><b>{f.fid}</b><span>{f.name}<small>{kindLabels[f.kind]} · U{f.universe + 1}.{f.address}</small></span>
              <button onClick={() => move(i, -1)} disabled={i === 0} aria-label="Up"><ArrowUp size={12} /></button>
              <button onClick={() => move(i, 1)} disabled={i === members.length - 1} aria-label="Down"><ArrowDown size={12} /></button>
              <button onClick={() => update({ fixtureIds: g.fixtureIds.filter((x) => x !== f.id) })} aria-label="Remove"><X size={12} /></button>
            </div>
          ))}{!members.length && <p className="muted-note">Empty — add fixtures below.</p>}</div>
        </div>
        <div>
          <h3>Add fixtures <em>{candidates.length}</em></h3>
          <label className="check-line"><input type="checkbox" checked={showGrouped} onChange={(e) => setShowGrouped(e.target.checked)} />Include fixtures already in another group{hidden > 0 && !showGrouped ? ` (${hidden} hidden)` : ''}</label>
          <div className="search-wrap small"><Search size={14} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by number, name or type" /></div>
          {L.selection.length > 0 && <Button size="sm" variant="outline" onClick={() => update({ fixtureIds: [...g.fixtureIds, ...L.selection.filter((id) => !g.fixtureIds.includes(id))] })}><Plus size={13} />Add current selection ({L.selection.length})</Button>}
          <div className="candidate-list">{candidates.slice(0, 80).map((f) => (
            <button key={f.id} onClick={() => update({ fixtureIds: [...g.fixtureIds, f.id] })}><b>{f.fid}</b><span>{f.name}<small>{kindLabels[f.kind]}</small></span>{inOther.has(f.id) && <i className="in-group" style={{ background: inOther.get(f.id) }} title="Already in another group" />}<Plus size={13} /></button>
          ))}</div>
          {candidates.length > 1 && <Button size="sm" variant="ghost" onClick={() => update({ fixtureIds: [...g.fixtureIds, ...candidates.map((f) => f.id)] })}>Add all {candidates.length} shown</Button>}
        </div>
      </div>
    </section>
  );
}
