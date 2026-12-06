'use client';
import FidField from './FidField';
import Venues from './Venues';
import Locked from './Locked';
import { AlignHorizontalSpaceAround, ArrowDownToLine, Box, CircleDot, GripVertical, Lightbulb, Lock, PenLine, Plus, RotateCcw, RotateCw, Trash2, Unlock } from 'lucide-react';
import { useState } from 'react';
import { useGroupColorMap } from './ControlPage';
import { useLumen } from './context';
import { fixtureMenu } from './menus';
import { usePageMenu } from './context';
import { defaultAim, ringFacing, rotateAbout, trussAt } from './geometry';
import { caps, kindLabels } from './roles';
import { motorClass, motorClasses } from './motion';
import StageView from './StageView';
import { arrangeOnTruss, type BarLayout } from './store';
import type { Curtain, Fixture, ShowState, Truss, Vec3, VideoWall } from './types';
import { Button, NumberField, Segmented } from './ui';

function withAim(show: ShowState, f: Fixture): Fixture {
  return !caps(f).hasPosition && f.position ? { ...f, aim: defaultAim(f, show) } : f;
}

export default function StagePage() {
  const L = useLumen();
  const { show, setShow, selection, select } = L;
  const [locked, setLocked] = useState(false);
  // Metre lines on the floor: horizontal (across, from the middle of the stage's depth) and vertical (up and down, from the centre line). Remembered.
  const [gridH, setGridH] = useState(() => { try { return localStorage.getItem('kinelight-grid-h') === '1'; } catch { return false; } });
  const [gridV, setGridV] = useState(() => { try { return localStorage.getItem('kinelight-grid-v') === '1'; } catch { return false; } });
  const keepGrid = (k: string, v: boolean) => { try { localStorage.setItem(k, v ? '1' : '0'); } catch { /* ignore */ } };
  const [truss, setTruss] = useState<string | null>(null);
  const [layout, setLayout] = useState<BarLayout>('alternate');
  const [drawing, setDrawing] = useState(false);
  const [curtain, setCurtain] = useState<string | null>(null);
  const selCurtain = (show.curtains || []).find((c) => c.id === curtain) || null;
  const setWall = (patch: Partial<VideoWall>) => setShow((s) => (s.videoWall ? { ...s, videoWall: { ...s.videoWall, ...patch } } : s));
  const updateCurtain = (id: string, patch: Partial<Curtain>) => setShow((s) => ({ ...s, curtains: (s.curtains || []).map((c) => (c.id === id ? { ...c, ...patch } : c)) }));
  const groupColor = useGroupColorMap();
  const unplaced = show.fixtures.filter((f) => !f.position);
  const sel = L.selectedFixtures.filter((f) => f.position);
  const selTruss = show.trusses.find((t) => t.id === truss) || null;

  const updateFixtures = (ids: number[], fn: (f: Fixture) => Fixture) => setShow((s) => ({ ...s, fixtures: s.fixtures.map((f) => (ids.includes(f.id) ? fn(f) : f)) }));
  /** Moving, raising or turning a bar takes its lights with it (and turns them to match). */
  const updateTruss = (id: string, patch: Partial<Truss>) => setShow((s) => {
    const old = s.trusses.find((t) => t.id === id)!;
    const next = { ...old, ...patch };
    const dx = next.x - old.x, dz = next.z - old.z, da = (next.angle || 0) - (old.angle || 0);
    return { ...s, trusses: s.trusses.map((t) => (t.id === id ? next : t)), fixtures: s.fixtures.map((f) => {
      if (f.trussId !== id || !f.position) return f;
      const r = da ? rotateAbout(old.x, old.z, f.position.x, f.position.z, da) : f.position;
      const moved = { ...f, position: { x: r.x + dx, y: next.y, z: r.z + dz }, yaw: da ? (f.yaw || 0) + da : f.yaw };
      return moved.kind !== 'mover' && da ? withAim(s, moved) : moved;
    }) };
  });

  const place = (ids: number[], point: Vec3) => {
    const t = trussAt(show.trusses, point.x, point.z, 0.6, 0.4);
    if (t) { hangOn(t, ids); return; }
    setShow((s) => ({ ...s, fixtures: s.fixtures.map((f) => {
      const i = ids.indexOf(f.id);
      if (i < 0) return f;
      return withAim(s, { ...f, position: { x: point.x + (i - (ids.length - 1) / 2) * 0.7, y: 0.2, z: point.z }, trussId: null, hang: 'up' });
    }) }));
    select(ids, 'replace');
    L.notify(`${ids.length} fixture${ids.length > 1 ? 's' : ''} placed on the floor`);
  };

  /** Hang fixtures on a bar: everything on that bar is re-spaced evenly, mixed types alternate. */
  const hangOn = (t: Truss, ids: number[]) => {
    const r = arrangeOnTruss(show, t.id, ids, layout);
    setShow(() => r.show);
    select(ids, 'replace');
    L.notify(`${t.name}: ${r.count} fixtures spaced evenly`);
  };
  const spreadOn = (t: Truss) => hangOn(t, sel.map((f) => f.id));

  const addTruss = (foh = false) => {
    const id = `truss-${Date.now()}`;
    // On stage: the next bar upstage. FOH: the next bar further out over the audience.
    const onStage = show.trusses.filter((t) => t.z <= 0), out = show.trusses.filter((t) => t.z > 0);
    const front = Math.max(2, (show.stage.apronDepth || 0) + 2);
    const z = foh ? (out.length ? Math.max(...out.map((t) => t.z)) + 2.5 : front) : onStage.length ? Math.max(-show.stage.depth, Math.min(...onStage.map((t) => t.z)) - 2) : -1;
    const n = foh ? out.length + 1 : onStage.length + 1;
    setShow((s) => ({ ...s, trusses: [...s.trusses, { id, name: foh ? `FOH ${n}` : `Truss ${n}`, x: 0, z, y: foh ? Math.max(s.stage.height, 6) : s.stage.height, length: foh ? Math.max(4, s.stage.width - 2) : s.stage.width - 2, angle: 0 }] }));
    setTruss(id); setCurtain(null);
  };
  const addCurtain = (points: { x: number; z: number }[]) => {
    const id = `curtain-${Date.now()}`;
    setShow((s) => ({ ...s, curtains: [...(s.curtains || []), { id, name: `Curtain ${(s.curtains?.length || 0) + 1}`, points, height: s.stage.height, color: '#2b2140' }] }));
    setCurtain(id); setTruss(null); setDrawing(false);
    L.notify('Curtain added — set its name, height and colour on the right');
  };

  // ---- right-click menus ----
  const deleteTruss = (id: string) => { setShow((s) => ({ ...s, trusses: s.trusses.filter((x) => x.id !== id), fixtures: s.fixtures.map((f) => (f.trussId === id ? { ...f, trussId: null } : f)) })); if (truss === id) setTruss(null); };
  const trussMenu = (e: React.MouseEvent, t: Truss) => {
    const onIt = show.fixtures.filter((f) => f.trussId === t.id).map((f) => f.id);
    const free = L.selectedFixtures.map((f) => f.id);
    L.openMenu(e, t.name, [
      { label: 'Select (edit on the right)', run: () => { setTruss(t.id); setCurtain(null); } },
      { label: `Select its ${onIt.length} lights`, disabled: !onIt.length, run: () => select(onIt) },
      'sep',
      { label: 'Turn 15° left', run: () => updateTruss(t.id, { angle: (t.angle || 0) - 15 }) },
      { label: 'Turn 15° right', run: () => updateTruss(t.id, { angle: (t.angle || 0) + 15 }) },
      { label: 'Square up (0°)', disabled: !t.angle, run: () => updateTruss(t.id, { angle: 0 }) },
      'sep',
      { label: `Hang the ${free.length} selected lights on it`, disabled: !free.length, run: () => hangOn(t, free) },
      { label: 'Space its lights evenly', disabled: !onIt.length, run: () => hangOn(t, onIt) },
      { label: 'Duplicate (2 m upstage)', run: () => setShow((s) => ({ ...s, trusses: [...s.trusses, { ...t, id: `truss-${Date.now()}`, name: `${t.name} (copy)`, z: t.z - 2 }] })) },
      { label: 'Rename…', run: () => { const n = window.prompt('Truss name', t.name); if (n?.trim()) updateTruss(t.id, { name: n.trim() }); } },
      { label: `Delete ${t.name}`, danger: true, hint: 'Its lights stay where they are', run: () => { if (window.confirm(`Delete ${t.name}? Its lights stay where they are.`)) deleteTruss(t.id); } },
    ]);
  };
  const curtainMenu = (e: React.MouseEvent, c: Curtain) => L.openMenu(e, c.name, [
    { label: 'Select (edit on the right)', run: () => { setCurtain(c.id); setTruss(null); } },
    { label: 'Rename…', run: () => { const n = window.prompt('Curtain name', c.name); if (n?.trim()) updateCurtain(c.id, { name: n.trim() }); } },
    { label: 'Height…', run: () => { const n = window.prompt('Height in metres', String(c.height)); if (n && Number.isFinite(Number(n))) updateCurtain(c.id, { height: Math.max(0.5, Number(n)) }); } },
    ...([['Black', '#111111'], ['Blue-black', '#1a1d2b'], ['Purple', '#2b2140'], ['Red', '#5a1515'], ['White', '#d8d8d8']] as const).map(([n, col]) => ({ label: `Colour: ${n}`, run: () => updateCurtain(c.id, { color: col }) })),
    'sep',
    { label: `Delete ${c.name}`, danger: true, run: () => { setShow((s) => ({ ...s, curtains: (s.curtains || []).filter((x) => x.id !== c.id) })); if (curtain === c.id) setCurtain(null); } },
  ]);
  usePageMenu(() => [
    { label: 'Add a truss over the stage', run: () => addTruss(false) },
    { label: 'Add a FOH truss', run: () => addTruss(true) },
    { label: drawing ? 'Stop drawing the curtain' : 'Draw a curtain', run: () => { if (!drawing) { L.setStageMode('plan'); setTruss(null); } setDrawing(!drawing); } },
    { label: show.videoWall ? 'Remove the video wall' : 'Add a video wall', run: () => setShow((s) => ({ ...s, videoWall: s.videoWall ? null : { width: Math.min(8, s.stage.width - 2), height: 4, bottom: 1, trussId: null, x: 0, z: -s.stage.depth + 0.5 } })) },
    'sep',
    { label: locked ? 'Unlock the rig' : 'Lock the rig', run: () => setLocked(!locked) },
    { label: L.stageMode === 'plan' ? 'Show in 3D' : 'Show the plan', run: () => L.setStageMode(L.stageMode === 'plan' ? '3d' : 'plan') },
  ]);

  const dragStart = (e: React.DragEvent, f: Fixture) => {
    const ids = selection.includes(f.id) ? L.selectedFixtures.filter((x) => !x.position).map((x) => x.id) : [f.id];
    e.dataTransfer.setData('text/lumen-fixtures', JSON.stringify(ids.length ? ids : [f.id]));
    e.dataTransfer.effectAllowed = 'move';
  };

  return (
    <div className="stage-page">
      <aside className="rig-panel">
        <Locked feature="venues" inline name="Venues"><Venues /></Locked>
        <section>
          <h3>Stage</h3>
          <div className="dims">
            {(['width', 'depth', 'height'] as const).map((k) => <NumberField key={k} label={k} suffix="m" min={1} max={100} step={0.5} value={show.stage[k]} onChange={(v) => setShow((s) => ({ ...s, stage: { ...s.stage, [k]: Math.max(1, v) } }))} />)}
          </div>
          <div className="apron-row">
            <label className="switch"><input type="checkbox" checked={(show.stage.apronDepth || 0) > 0} onChange={(e) => setShow((s) => ({ ...s, stage: { ...s.stage, apronDepth: e.target.checked ? 2 : 0, apronWidth: s.stage.apronWidth || Math.min(6, s.stage.width), apronFront: s.stage.apronFront ?? Math.min(4.5, s.stage.apronWidth || s.stage.width) } }))} /><span />Apron</label>
            {(show.stage.apronDepth || 0) > 0 && <div className="dims">
              <NumberField label="Depth" suffix="m" min={0.5} max={30} step={0.25} value={show.stage.apronDepth || 0} onChange={(v) => setShow((s) => ({ ...s, stage: { ...s.stage, apronDepth: Math.max(0.5, v) } }))} />
              <NumberField label="Back width" suffix="m" min={0.5} max={100} step={0.5} value={show.stage.apronWidth || show.stage.width} onChange={(v) => setShow((s) => ({ ...s, stage: { ...s.stage, apronWidth: Math.max(0.5, v) } }))} />
              <NumberField label="Front width" suffix="m" min={0.2} max={100} step={0.5} value={show.stage.apronFront ?? show.stage.apronWidth ?? show.stage.width} onChange={(v) => setShow((s) => ({ ...s, stage: { ...s.stage, apronFront: Math.max(0.2, v) } }))} />
            </div>}
          </div>
          <div className="apron-row" title="Open air: the 3D view shows sky, a field, the stage roof, PA and a crowd">
            <label className="switch"><input type="checkbox" checked={!!show.stage.outdoor} onChange={(e) => setShow((s) => ({ ...s, stage: { ...s.stage, outdoor: e.target.checked } }))} /><span />Outdoor stage</label>
          </div>
        </section>
        <section>
          <div className="section-head"><h3>Trusses & bars</h3><div className="head-buttons"><Button size="sm" variant="outline" onClick={() => addTruss(false)} title="Add a bar over the stage"><Plus size={13} />Stage</Button><Button size="sm" variant="outline" onClick={() => addTruss(true)} title="Add a front-of-house bar over the audience"><Plus size={13} />FOH</Button></div></div>
          {(() => {
            // Circular truss: turn every light on it to face out of the ring, or into it, so they all tilt out and in together.
            const ring = ringFacing(show.trusses); if (!ring.size) return null;
            const n = show.fixtures.filter((f) => f.trussId && ring.has(f.trussId)).length;
            const face = (inwards: boolean) => {
              setShow((s) => { const r = ringFacing(s.trusses); return { ...s, fixtures: s.fixtures.map((f) => { const y = f.trussId ? r.get(f.trussId) : undefined; if (y == null) return f; const yaw = inwards ? (y > 0 ? y - 180 : y + 180) : y; const g = { ...f, yaw }; return g.kind !== 'mover' ? withAim(s, g) : g; }) }; });
              L.notify(`${n} light${n === 1 ? '' : 's'} on the ring now face ${inwards ? 'in' : 'out'}`);
            };
            return <div className="ring-face" title="Lights on a circular truss are rigged square to it, so they all tilt out and in together"><span>Ring lights face</span><Button size="sm" variant="outline" onClick={() => face(false)}>Out</Button><Button size="sm" variant="outline" onClick={() => face(true)}>In</Button></div>;
          })()}
          {/* A compact list: just the bars. Click one to edit its length, height, depth and angle on the right. */}
          <div className="truss-list pills">{show.trusses.map((t) => {
            const n = show.fixtures.filter((f) => f.trussId === t.id).length;
            return <button key={t.id} className={'truss-item' + (truss === t.id ? ' active' : '')} onContextMenu={(e) => trussMenu(e, t)} onClick={() => { setTruss(truss === t.id ? null : t.id); setCurtain(null); }} title={`${t.name} — ${t.z > 0 ? 'FOH, ' : ''}${t.length} m long, ${t.y} m high${t.angle ? `, ${t.angle}°` : ''}. Click to edit`}>
              <strong>{t.name}</strong>{t.z > 0 && <em className="truss-foh">FOH</em>}{n > 0 && <b className="truss-count">{n}</b>}
            </button>;
          })}</div>
          {(() => { const t = show.trusses.find((x) => x.id === truss); if (!t) return null; const n = show.fixtures.filter((f) => f.trussId === t.id).length;
            return <small className="truss-detail pill-detail">{t.name}: {t.length} m · {t.y} m high{t.angle ? ` · ${t.angle}°` : ''} · {n} fixture{n === 1 ? '' : 's'} — edit on the right</small>; })()}
          {truss && <div className="bar-layout">
            <span>Hanging several on one bar</span>
            <Segmented value={layout} onChange={setLayout} options={[['alternate', 'Alternate types'], ['together', 'Types together']]} />
          </div>}
        </section>
        <section>
          <div className="section-head"><h3>Curtains</h3><Button size="sm" variant={drawing ? 'accent' : 'outline'} onClick={() => { if (!drawing) { L.setStageMode('plan'); setTruss(null); } setDrawing(!drawing); }}><PenLine size={13} />{drawing ? 'Drawing…' : 'Draw'}</Button></div>
          {drawing && <p className="muted-note">Click points on the plan. Double-click or Enter to finish, ⌫ removes the last point, Esc cancels.</p>}
          <div className="truss-list pills">{(show.curtains || []).map((c) => (
            <button key={c.id} className={'truss-item' + (curtain === c.id ? ' active' : '')} onContextMenu={(e) => curtainMenu(e, c)} onClick={() => { setCurtain(curtain === c.id ? null : c.id); setTruss(null); }} title={`${c.name} — ${c.height} m high. Click to edit`}>
              <span className="curtain-icon" style={{ background: c.color }} /><strong>{c.name}</strong>
            </button>
          ))}{!(show.curtains || []).length && !drawing && <p className="muted-note">Draw drapes, legs and borders on the plan.</p>}</div>
          {(() => { const c = (show.curtains || []).find((x) => x.id === curtain); return c ? <small className="truss-detail pill-detail">{c.name}: {c.points.length} points · {c.height} m high — edit on the right</small> : null; })()}
        </section>
        <section>
          <div className="apron-row">
            <label className="switch"><input type="checkbox" checked={!!show.videoWall} onChange={(e) => setShow((s) => ({ ...s, videoWall: e.target.checked ? { width: Math.min(8, s.stage.width - 2), height: 4, bottom: 1, trussId: null, x: 0, z: -s.stage.depth + 0.4 } : null }))} /><span />Video wall</label>
            {show.videoWall && <>
              <div className="dims">
                <NumberField label="Width" suffix="m" min={0.5} max={60} step={0.5} value={show.videoWall.width} onChange={(v) => setWall({ width: Math.max(0.5, v) })} />
                <NumberField label="Height" suffix="m" min={0.5} max={30} step={0.5} value={show.videoWall.height} onChange={(v) => setWall({ height: Math.max(0.5, v) })} />
                <NumberField label="Off the floor" suffix="m" min={0} max={30} step={0.25} value={show.videoWall.bottom} onChange={(v) => setWall({ bottom: Math.max(0, v) })} />
              </div>
              <label className="field"><span>Hung from</span>
                <select value={show.videoWall.trussId || ''} onChange={(e) => { const id = e.target.value || null; const t = show.trusses.find((x) => x.id === id); setWall({ trussId: id, ...(t ? { bottom: Math.max(0, Math.round((t.y - 0.3 - show.videoWall!.height) * 4) / 4) } : {}) }); }}>
                  <option value="">Not on a bar (ground-stacked)</option>
                  {show.trusses.map((t) => <option key={t.id} value={t.id}>{t.name} — {t.y} m high</option>)}
                </select>
              </label>
              {!show.videoWall.trussId && <div className="dims two">
                <NumberField label="Across" suffix="m" step={0.25} value={show.videoWall.x} onChange={(v) => setWall({ x: v })} />
                <NumberField label="Depth" suffix="m" step={0.25} value={-show.videoWall.z} onChange={(v) => setWall({ z: -v })} />
              </div>}
              <p className="muted-note">Shows the video of the piece that’s loaded (Shows screen or Load from show), in time with the track. See it in 3D.</p>
            </>}
          </div>
        </section>
        <section className="unplaced">
          <div className="section-head"><h3>Not on stage <em>{unplaced.length}</em></h3>{unplaced.length > 0 && show.trusses[0] && <Button size="sm" variant="ghost" onClick={() => { select(unplaced.map((f) => f.id)); }}>Select all</Button>}</div>
          {unplaced.length ? <>
            <p className="muted-note">Drag onto the stage. Drop on a truss to hang, anywhere else to put it on the floor.</p>
            <div className="unplaced-list">{unplaced.map((f) => (
              <div key={f.id} draggable onDragStart={(e) => dragStart(e, f)} onContextMenu={(e) => { const ids = selection.includes(f.id) ? L.selectedFixtures.filter((x) => !x.position).map((x) => x.id) : [f.id]; L.openMenu(e, f.name, [
                { label: ids.length > 1 ? `Put the ${ids.length} in the middle of the stage` : 'Put in the middle of the stage', run: () => place(ids, { x: 0, y: 0, z: -show.stage.depth / 2 }) },
                ...(selTruss ? [{ label: `Hang on ${selTruss.name}`, run: () => hangOn(selTruss, ids) }] : show.trusses.slice(0, 6).map((t) => ({ label: `Hang on ${t.name}`, run: () => hangOn(t, ids) }))),
                'sep',
                { label: 'Open fixture…', run: () => L.openFixture(f.id) },
              ]); }} className={'unplaced-item' + (selection.includes(f.id) ? ' selected' : '')} onClick={(e) => select([f.id], e.shiftKey || e.metaKey ? 'toggle' : 'replace')}>
                <GripVertical size={14} /><b>{f.fid}</b><span>{f.name}<small>{kindLabels[f.kind]} · U{f.universe + 1}.{f.address}</small></span>
              </div>
            ))}</div>
            {selTruss && L.selectedFixtures.some((f) => !f.position) && <Button className="wide" onClick={() => { const ids = L.selectedFixtures.filter((f) => !f.position).map((f) => f.id); place(ids, { x: selTruss.x, y: 0, z: selTruss.z }); }}><ArrowDownToLine size={14} />Hang selected on {selTruss.name}</Button>}
          </> : <p className="muted-note">Every fixture is on the stage.</p>}
        </section>
      </aside>

      <div className="stage-col">
        <StageView show={show} engine={L.stageEngine} selection={selection} view={L.stageMode} editable={!locked} gridH={gridH} gridV={gridV} onTrussMenu={(id, e) => { const t = show.trusses.find((x) => x.id === id); if (t) trussMenu(e as unknown as React.MouseEvent, t); }} onCurtainMenu={(id, e) => { const c = (show.curtains || []).find((x) => x.id === id); if (c) curtainMenu(e as unknown as React.MouseEvent, c); }} onFloorMenu={(at, e) => L.openMenu(e, 'Stage floor', [
            { label: L.selectedFixtures.length ? `Place the ${L.selectedFixtures.length} selected lights here` : 'Place the selected lights here', disabled: !L.selectedFixtures.length, run: () => place(L.selectedFixtures.map((f) => f.id), at) },
            { label: 'Add a truss here', run: () => { const id = `truss-${Date.now()}`; setShow((s) => ({ ...s, trusses: [...s.trusses, { id, name: `Truss ${s.trusses.length + 1}`, x: Math.round(at.x * 2) / 2, z: Math.round(at.z * 2) / 2, y: s.stage.height, length: Math.max(4, s.stage.width - 2), angle: 0 } as Truss] })); setTruss(id); } },
            { label: 'Draw a curtain', run: () => { L.setStageMode('plan'); setTruss(null); setDrawing(true); } },
            'sep',
            { label: locked ? 'Unlock the rig' : 'Lock the rig', run: () => setLocked(!locked) },
            { label: 'Clear selection', run: () => select([]) },
          ])} onFixtureMenu={(id, e) => { const f = show.fixtures.find((x) => x.id === id); if (f) L.openMenu(e, f.name, [...fixtureMenu(L, f), 'sep', { label: 'Take off the stage', run: () => setShow((s0) => ({ ...s0, fixtures: s0.fixtures.map((x) => (x.id === id ? { ...x, position: null, trussId: null } : x)) })) }]); }} selectedTruss={truss} groupColor={groupColor}
          curtainMode={drawing && L.stageMode === 'plan'} onDrawCurtain={addCurtain} selectedCurtain={curtain} onSelectCurtain={setCurtain}
          onRotateTruss={(id, angle) => updateTruss(id, { angle })}
          onSelect={select} onSelectTruss={setTruss}
          onMoveFixtures={(moves) => setShow((s) => ({ ...s, fixtures: s.fixtures.map((f) => { const m = moves.find((x) => x.id === f.id); if (!m) return f; return withAim(s, { ...f, position: m.position, trussId: m.trussId, hang: m.trussId ? 'down' : f.hang }); }) }))}
          onMoveTruss={(id, x, z) => updateTruss(id, { x, z })}
          onDropFixtures={place}>
          <Segmented value={L.stageMode} onChange={L.setStageMode} options={[['plan', <><CircleDot size={13} />Plan</>], ['3d', <><Box size={13} />3D</>]]} />
          <Button size="sm" variant={locked ? 'accent' : 'outline'} onClick={() => setLocked(!locked)}>{locked ? <><Lock size={13} />Rig locked</> : <><Unlock size={13} />Rig unlocked</>}</Button>
          <Button size="sm" variant={gridH ? 'accent' : 'outline'} onClick={() => { setGridH(!gridH); keepGrid('kinelight-grid-h', !gridH); }} title="Lines across the stage a metre apart, from the middle of its depth">Horizontal</Button>
          <Button size="sm" variant={gridV ? 'accent' : 'outline'} onClick={() => { setGridV(!gridV); keepGrid('kinelight-grid-v', !gridV); }} title="Lines up and down the stage a metre apart, from the centre line">Vertical</Button>
          <span className="overlay-note">{drawing ? 'Drawing a curtain — click points, double-click to finish' : locked ? 'Dragging selects only' : 'Drag lights & trusses · drag a bar’s round handle to angle it · ⌥ skips snapping'}</span>
        </StageView>
      </div>

      <aside className="inspector">
        {selCurtain && !sel.length && <CurtainInspector c={selCurtain} onChange={(p) => updateCurtain(selCurtain.id, p)} onDelete={() => { setShow((s) => ({ ...s, curtains: (s.curtains || []).filter((x) => x.id !== selCurtain.id) })); setCurtain(null); }} />}
        {selTruss && !sel.length && !selCurtain && <TrussInspector t={selTruss} onChange={(p) => updateTruss(selTruss.id, p)} onDelete={() => { setShow((s) => ({ ...s, trusses: s.trusses.filter((x) => x.id !== selTruss.id), fixtures: s.fixtures.map((f) => (f.trussId === selTruss.id ? { ...f, trussId: null } : f)) })); setTruss(null); }} />}
        {sel.length > 0 && <FixtureInspector list={sel} update={(fn) => updateFixtures(sel.map((f) => f.id), fn)} trusses={show.trusses} spreadOn={spreadOn} />}
        {!sel.length && !selTruss && !selCurtain && <div className="inspector-empty"><Lightbulb size={20} /><strong>Select a light or truss</strong><p>Click to select, shift-click to add, or drag a box on empty floor. Then set exact positions here.</p>
          <div className="legend">{Object.entries(kindLabels).map(([k, label]) => <span key={k}><i className={'legend-' + k} />{label}</span>)}</div>
        </div>}
      </aside>
    </div>
  );
}

function TrussInspector({ t, onChange, onDelete }: { t: Truss; onChange: (p: Partial<Truss>) => void; onDelete: () => void }) {
  return (
    <div className="inspector-body">
      <p className="eyebrow">TRUSS</p>
      <input className="inspector-title" value={t.name} onChange={(e) => onChange({ name: e.target.value })} />
      <div className="field-grid two">
        <NumberField label="Length" suffix="m" step={0.5} min={0.5} value={t.length} onChange={(v) => onChange({ length: Math.max(0.5, v) })} />
        <NumberField label="Height" suffix="m" step={0.25} min={0} value={t.y} onChange={(v) => onChange({ y: Math.max(0, v) })} />
        <NumberField label="Across (x)" suffix="m" step={0.25} value={t.x} onChange={(v) => onChange({ x: v })} />
        <NumberField label="Depth" suffix="m" step={0.25} value={-t.z} onChange={(v) => onChange({ z: -v })} />
      </div>
      <div className="angle-row">
        <NumberField label="Angle" suffix="°" step={5} min={-90} max={90} value={t.angle || 0} onChange={(v) => onChange({ angle: Math.max(-90, Math.min(90, v)) })} />
        <button onClick={() => onChange({ angle: Math.max(-90, (t.angle || 0) - 15) })} title="Turn 15° clockwise"><RotateCw size={14} /></button>
        <button onClick={() => onChange({ angle: Math.min(90, (t.angle || 0) + 15) })} title="Turn 15° anticlockwise"><RotateCcw size={14} /></button>
        <button onClick={() => onChange({ angle: 0 })} title="Square to the stage">0°</button>
      </div>
      <p className="muted-note">Or drag the round handle at the bar’s end on the plan. Lights on the bar turn with it.</p>
      <p className="muted-note">Depth is measured upstage from the stage edge; negative numbers are over the audience (FOH).</p>
      <Button variant="danger" size="sm" onClick={onDelete}><Trash2 size={13} />Delete truss</Button>
    </div>
  );
}

function CurtainInspector({ c, onChange, onDelete }: { c: Curtain; onChange: (p: Partial<Curtain>) => void; onDelete: () => void }) {
  const colours = ['#2b2140', '#111111', '#3b0d12', '#0f1e3d', '#1f2b1a', '#e8e4d8'];
  return (
    <div className="inspector-body">
      <p className="eyebrow">CURTAIN</p>
      <input className="inspector-title" value={c.name} onChange={(e) => onChange({ name: e.target.value })} />
      <NumberField label="Height" suffix="m" step={0.5} min={0.5} value={c.height} onChange={(v) => onChange({ height: Math.max(0.5, v) })} />
      <div className="ge-colors">{colours.map((x) => <button key={x} aria-label={`Colour ${x}`} className={x === c.color ? 'active' : ''} style={{ background: x }} onClick={() => onChange({ color: x })} />)}</div>
      <p className="muted-note">{c.points.length} points · {c.points.slice(1).reduce((n, p, i) => n + Math.hypot(p.x - c.points[i].x, p.z - c.points[i].z), 0).toFixed(1)} m of drape. Shown as fabric in 3D.</p>
      <Button variant="danger" size="sm" onClick={onDelete}><Trash2 size={13} />Delete curtain</Button>
    </div>
  );
}

function FixtureInspector({ list, update, trusses, spreadOn }: { list: Fixture[]; update: (fn: (f: Fixture) => Fixture) => void; trusses: Truss[]; spreadOn: (t: Truss) => void }) {
  const f = list[0];
  const single = list.length === 1;
  const pos = f.position!;
  const anyMover = list.some((x) => caps(x).hasPosition);
  const setPos = (k: keyof Vec3, v: number) => update((x) => ({ ...x, position: { ...x.position!, [k]: single ? v : k === 'y' ? v : x.position![k] }, trussId: k === 'y' ? null : x.trussId }));
  return (
    <div className="inspector-body">
      <p className="eyebrow">{single ? `FIXTURE ${f.fid}` : `${list.length} FIXTURES`}</p>
      <h2 className="inspector-name">{single ? f.name : list.map((x) => x.fid).join(', ')}</h2>
      {single && <p className="muted-note">{f.manufacturer} {f.model} · {kindLabels[f.kind]}</p>}
      {single && <div className="field-grid three"><FidField id={f.id} label="Fixture number" /></div>}
      <div className="field-grid three">
        <NumberField label="Across" suffix="m" step={0.25} value={pos.x} onChange={(v) => setPos('x', v)} className={single ? '' : 'disabled'} />
        <NumberField label="Height" suffix="m" step={0.25} value={pos.y} onChange={(v) => setPos('y', v)} />
        <NumberField label="Depth" suffix="m" step={0.25} value={-pos.z} onChange={(v) => setPos('z', -v)} className={single ? '' : 'disabled'} />
      </div>
      <label className="field"><span>Mounted</span>
        <Segmented value={f.hang || 'down'} onChange={(v) => update((x) => ({ ...x, hang: v }))} options={[['down', 'Hanging'], ['up', 'Floor / standing']]} />
      </label>
      <div className="rotate-fields" title="Turn the fixture where it's rigged. Y faces it round (about the vertical). X tips it forward or back. Z leans it to one side. Aiming, follow spots and the 3D view all take it into account.">
        <span className="rotate-label">Rotate</span>
        <div className="field-grid three">
          <NumberField label="X · tip" suffix="°" step={5} min={-180} max={180} value={f.rotX || 0} onChange={(v) => update((x) => ({ ...x, rotX: v || undefined }))} />
          <NumberField label="Y · facing" suffix="°" step={15} value={f.yaw || 0} onChange={(v) => update((x) => ({ ...x, yaw: v }))} />
          <NumberField label="Z · lean" suffix="°" step={5} min={-180} max={180} value={f.rotZ || 0} onChange={(v) => update((x) => ({ ...x, rotZ: v || undefined }))} />
        </div>
        {(f.rotX || f.rotZ) ? <button className="link-btn" onClick={() => update((x) => ({ ...x, rotX: undefined, rotZ: undefined }))}>Straighten (X and Z back to 0)</button> : null}
      </div>
      {anyMover && <>
        <div className="field-grid two">
          <NumberField label="Pan range" suffix="°" step={10} value={f.panRange || 540} onChange={(v) => update((x) => ({ ...x, panRange: v }))} />
          <NumberField label="Tilt range" suffix="°" step={10} value={f.tiltRange || 270} onChange={(v) => update((x) => ({ ...x, tiltRange: v }))} />
        </div>
        <label className="field-stack" title="How quickly the motors pan and tilt — the stage view moves the lights at this speed, like the real ones">Pan / tilt speed
          <select value={f.motorSpeed || ''} onChange={(e) => update((x) => ({ ...x, motorSpeed: (e.target.value || undefined) as Fixture['motorSpeed'] }))}>
            <option value="">Auto — {motorClasses.find((m) => m[0] === motorClass({ ...f, motorSpeed: undefined }))?.[1].toLowerCase()}{f.weight ? ` (${f.weight} kg)` : ''}</option>
            {motorClasses.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <div className="toggle-pair">
          <label><input type="checkbox" checked={!!f.invertPan} onChange={(e) => update((x) => ({ ...x, invertPan: e.target.checked }))} />Invert pan</label>
          <label><input type="checkbox" checked={!!f.invertTilt} onChange={(e) => update((x) => ({ ...x, invertTilt: e.target.checked }))} />Invert tilt</label>
        </div>
      </>}
      <div className="field-grid two">
        <NumberField label="Beam min" suffix="°" step={1} value={f.beam?.[0] ?? 25} onChange={(v) => update((x) => ({ ...x, beam: [v, x.beam?.[1] ?? v] }))} />
        <NumberField label="Beam max" suffix="°" step={1} value={f.beam?.[1] ?? 25} onChange={(v) => update((x) => ({ ...x, beam: [x.beam?.[0] ?? v, v] }))} />
      </div>
      {list.length > 0 && <div className="spread-box"><span><AlignHorizontalSpaceAround size={14} />Hang & space evenly on</span><div>{trusses.map((t) => <button key={t.id} onClick={() => spreadOn(t)}>{t.name}</button>)}</div></div>}
      <Button variant="outline" size="sm" onClick={() => update((x) => ({ ...x, position: null, trussId: null }))}><Trash2 size={13} />Take off stage</Button>
    </div>
  );
}
