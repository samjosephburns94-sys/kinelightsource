'use client';
import { Box, Camera, CircleDot, Columns2, Layers, MonitorUp, MousePointerClick, Pencil, Plus, Users } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { wallFade } from './wallFade';
import { byColour } from './colourSort';
import { onPanel } from './panels';
import { tracker } from './tracking';
import CamView from './CamView';
import { useLumen, usePageMenu } from './context';
import { CueGo, CueStack } from './CuesPage';
import { groupMenu, masterMenu } from './menus';
import { clearRefs } from './palettes';
import { aimSelection, getIntensity, setIntensity } from './prog';
import { defaultTracking, followWith } from './followspots';
import { caps } from './roles';
import ProgrammerPanel from './Programmer';
import ShowBar from './ShowBar';
import { beamsOnly, camMove, camViews } from './beamsOnly';
import TimelineDrawer from './TimelineDrawer';
import { SfxHolds } from './SfxPage';
import { HouseQuick } from './HousePage';
import { houseOf } from './house';
import { isFiring, isSfx, sfxConfig } from './sfx';
import StageView from './StageView';
import { groupColors } from './store';
import { Button, Fader, Segmented, Slider } from './ui';

/**
 * Its children are given the video wall's level as it is right now. The show only holds where the wall is going; a
 * picture fade runs outside the page (wallFade), so while one runs this small piece alone is redrawn to follow it.
 */
function WallNow({ target, children }: { target: number; children: (now: number, fading: boolean) => React.ReactNode }) {
  useSyncExternalStore(wallFade.subscribe, () => wallFade.stamp, () => 0);
  return <>{children(wallFade.now(target), !!wallFade.running)}</>;
}

export function useGroupColorMap() {
  const { show } = useLumen();
  return useMemo(() => {
    const map: Record<number, string> = {};
    for (const g of [...show.groups].reverse()) for (const id of g.fixtureIds) map[id] = g.color;
    return map;
  }, [show.groups]);
}

/** The tracking camera on Control. When it isn't running, one button starts it with the camera chosen on the Tracking screen. */
function CamPanel({ followed, onPick }: { followed: Set<number>; onPick: (id: number) => void }) {
  const L = useLumen();
  const running = useSyncExternalStore((fn) => tracker.subscribe(fn), () => tracker.running, () => false);
  const loading = useSyncExternalStore((fn) => tracker.subscribe(fn), () => tracker.loading, () => false);
  const [busy, setBusy] = useState(false);
  const start = async () => {
    setBusy(true);
    let id = ''; try { id = localStorage.getItem('lumen-camera') || ''; } catch { /* ignore */ }
    try { await tracker.startCamera(id); L.notify('Camera on — following people'); }
    catch { L.notify(tracker.error || 'Could not start the camera — check the browser is allowed to use it'); }
    finally { setBusy(false); }
  };
  return (
    <div className="ctl-cam">
      <CamView followed={followed} onPick={onPick} />
      {!running && <div className="cam-start">
        <strong>{loading || busy ? 'Starting the camera…' : 'The camera is off'}</strong>
        <span>Turn it on to see the stage and follow dancers with the lights.</span>
        <div>
          <Button onClick={start} disabled={loading || busy}><Camera size={14} />Start camera</Button>
          <Button variant="ghost" onClick={() => L.go('tracking')}>Camera settings</Button>
        </div>
      </div>}
    </div>
  );
}

export default function ControlPage() {
  const L = useLumen();
  const { show, setShow, selection, select } = L;
  const [pointMode, setPointMode] = useState(false);
  const bare = useSyncExternalStore((fn) => beamsOnly.subscribe(fn), () => beamsOnly.on, () => true);
  const camMode = useSyncExternalStore((fn) => camMove.subscribe(fn), () => camMove.mode, () => 'select' as const);
  const groupColor = useGroupColorMap();
  // What fills the stage area: the plan, the 3D view, the tracking camera, or the stage and camera side by side.
  type CtlView = 'plan' | '3d' | 'camera' | 'split';
  const [camTab, setCamTab] = useState<'camera' | 'split' | null>(() => { try { const v = localStorage.getItem('lumen-ctl-view'); return v === 'camera' || v === 'split' ? v : null; } catch { return null; } });
  const ctlView: CtlView = camTab ?? (L.stageMode === '3d' ? '3d' : 'plan');
  const setCtlView = (v: CtlView) => {
    if (v === 'plan' || v === '3d') { L.setStageMode(v); setCamTab(null); } else setCamTab(v);
    try { localStorage.setItem('lumen-ctl-view', v); } catch { /* ignore */ }
  };
  const editing = selection.length > 0 || pointMode;
  // The whole bottom row (faders, smoke, house, GO, cues) can be tucked away to a tab (remembered).
  const [stripMin, setStripMinState] = useState(() => { try { return localStorage.getItem('kinelight-strip-min') === '1'; } catch { return false; } });
  const setStripMin = (v: boolean) => { setStripMinState(v); try { localStorage.setItem('kinelight-strip-min', v ? '1' : '0'); } catch { /* ignore */ } };
  const stripRef = useRef(stripMin);
  useEffect(() => { stripRef.current = stripMin; });
  useEffect(() => onPanel('strip', () => setStripMin(!stripRef.current)), []); // eslint-disable-line react-hooks/exhaustive-deps
  const followedIds = new Set((show.tracking?.spots || []).filter((sp) => sp.enabled && sp.mode === 'person' && sp.personId != null).map((sp) => sp.personId!));
  /** Put the selected moving lights on a person (clicked on the stage, the camera window or the 3D window). */
  const pickPerson = (id: number) => {
    const movers = L.selectedFixtures.filter((f) => caps(f).hasPosition && f.position);
    if (!movers.length) { L.notify(`Person #${id} — select moving lights first, then click them to follow`); return; }
    setShow((s) => ({ ...s, tracking: followWith(s.tracking || defaultTracking(s), movers.map((m) => m.id), { mode: 'person', personId: id }) }));
    const dark = movers.filter((m) => getIntensity(m, L.prog) < 0.05);
    if (dark.length) L.setProg((p) => setIntensity(p, dark, 1));
    L.notify(`${movers.length} light${movers.length > 1 ? 's' : ''} following #${id}`);
  };

  const groupFromSelection = () => {
    if (!selection.length) return;
    const id = Date.now();
    setShow((s) => ({ ...s, groups: [...s.groups, { id, name: `Group ${s.groups.length + 1}`, color: groupColors[s.groups.length % groupColors.length], fixtureIds: [...selection], master: 1 }] }));
    L.notify(`Group ${show.groups.length + 1} created with ${selection.length} fixtures — rename it on the Groups page`);
  };

  usePageMenu(() => [
    { label: L.stageMode === '3d' ? 'Show the plan' : 'Show in 3D', run: () => setCtlView(L.stageMode === '3d' ? 'plan' : '3d') },
    { label: 'Record a look…', hint: 'L, then R', run: () => L.openLooks(true) },
    { label: 'Make a group from the selection', hint: '⌘G', disabled: !selection.length, run: groupFromSelection },
    { label: 'Open the stage on a second screen', run: () => { if (!window.open('/?screen=stage', 'lumen-screen-stage', 'popup,width=1280,height=760')) L.notify('Allow pop-ups for Kinelight to open a second screen'); } },
  ]);
  const viewTabs = <Segmented value={ctlView} onChange={setCtlView} options={[['plan', <><CircleDot size={13} />Plan</>], ['3d', <><Box size={13} />3D</>], ['camera', <><Camera size={13} />Camera</>], ['split', <><Columns2 size={13} />Stage + camera</>]]} />;

  return (
    <div className={'control-page' + (stripMin ? ' strip-min' : '')}>
      <div className="group-strip">
        <button className={'group-tile all' + (selection.length && selection.length === show.fixtures.filter((f) => f.position && f.kind !== 'sfx').length ? ' active' : '')} onClick={() => select(show.fixtures.filter((f) => f.position && f.kind !== 'sfx').map((f) => f.id))}>
          <Layers size={16} /><span><strong>All on stage</strong><small>{show.fixtures.filter((f) => f.position && f.kind !== 'sfx').length}</small></span>
        </button>
        {/* Sorted by colour (round the colour wheel, greys last), then by name. The 1–9 keys keep their own order. */}
        {[...show.groups].sort(byColour).map((g, k, arr) => { const i = show.groups.indexOf(g); const newColour = k > 0 && arr[k - 1].color.toLowerCase() !== g.color.toLowerCase();
          // Tap to add a group, tap again to take it out (so several groups can be controlled together); double-click = just this group.
          const active = g.fixtureIds.length > 0 && g.fixtureIds.every((id) => selection.includes(id));
          return (
            <Fragment key={g.id}>{newColour && <i className="group-gap" aria-hidden="true" />}{(k === 0 || newColour) && show.colourNames?.[g.color.toLowerCase()] && <span className="group-colour-name" style={{ '--g': g.color } as React.CSSProperties}>{show.colourNames[g.color.toLowerCase()]}</span>}
            <button className={'group-tile' + (active ? ' active' : '')} onContextMenu={(e) => L.openMenu(e, g.name, groupMenu(L, g))} style={{ '--g': g.color } as React.CSSProperties} onClick={() => (active ? select(selection.filter((id) => !g.fixtureIds.includes(id)), 'replace') : select(g.fixtureIds, 'add'))} onDoubleClick={() => select(g.fixtureIds, 'replace')} title={`${g.name}${i < 9 ? ` (${i + 1})` : ''} — tap to add or take out, double-click for just this group`}>
              <i /><span><strong>{g.name}</strong></span>
            </button></Fragment>
          );
        })}
        <button className="group-tile add" disabled={!selection.length} onClick={groupFromSelection} title="Make a group from the current selection (⌘G)"><Plus size={15} /><span><strong>Group</strong><small>from selection</small></span></button>
      </div>

      <div className="control-main">
        <div className={'stage-col view-' + ctlView}>
          {ctlView === 'camera' ? <div className="stage-cam">
            <div className="stage-cam-bar">{viewTabs}<span className="cam-bar-hint">Select moving lights, then click a dancer to follow them</span></div>
            <CamPanel followed={followedIds} onPick={pickPerson} />
          </div> : <div className="stage-pane">
          <StageView show={show} engine={L.stageEngine} selection={selection} view={L.stageMode} editable={false} pointMode={pointMode} groupColor={groupColor} rightPoint
            onPointDrag={(on) => { if (on && !L.selectedFixtures.length) L.notify('Select some lights, then hold the right button and drag to point them'); }}
            onSelect={select}
            onPickPerson={pickPerson}
            onPoint={(p, dragging) => {
              if (!L.selectedFixtures.length) return;
              const r = aimSelection(show, L.prog, L.selectedFixtures, () => p);
              L.setProg(() => clearRefs(r.prog, L.selectedFixtures, 'position'));
              // While the right button is held, only the moving lights follow (fixed lights take the spot on release,
              // so dragging doesn't fill Undo).
              if (dragging) return;
              if (r.show !== show) setShow(() => r.show);
              if (r.missed) L.notify(`${r.missed} fixture${r.missed > 1 ? 's' : ''} can't reach that spot`);
            }}>
            {viewTabs}
            {L.stageMode === '3d' && <div className="cam-seg" role="group" aria-label="What dragging on the stage does"><button className={camMode === 'select' ? 'on' : ''} aria-pressed={camMode === 'select'} onClick={() => camMove.set('select')} title="Click lights to select them">Select</button><button className={camMode === 'turn' ? 'on' : ''} aria-pressed={camMode === 'turn'} onClick={() => camMove.set('turn')} title="Drag swings the camera round the point it's looking at · scroll to zoom">Turn</button><button className={camMode === 'slide' ? 'on' : ''} aria-pressed={camMode === 'slide'} onClick={() => camMove.set('slide')} title="Drag moves the camera up, down, left and right · scroll to zoom">Slide</button></div>}
            {L.stageMode === '3d' && <div className="cam-views" role="group" aria-label="Camera views">{camViews.map(([k, name, tip]) => <button key={k} className="chip-btn" onClick={() => camMove.go(k)} title={tip}>{name}</button>)}</div>}
            {L.stageMode === '3d' && <button className={'chip-btn beams-only-btn' + (bare ? ' on' : '')} aria-pressed={bare} onClick={() => beamsOnly.set(!bare)} title="3D: hide the drawn outlines around the stage, trusses and lights">No outlines</button>}
            <div className="haze-control" title="Room light — turn it down to see only the beams"><Slider label="Room light" value={show.ambient ?? 1} onChange={(v) => setShow((s) => ({ ...s, ambient: v }))} display={`${Math.round((show.ambient ?? 1) * 100)}`} /></div>
            {L.stageMode === '3d' && <div className="haze-control"><Slider label="Haze" value={show.haze} onChange={(v) => setShow((s) => ({ ...s, haze: v }))} /></div>}
            {show.videoWall && <div className="wall-control" title="What the video wall shows">
              <span>Wall</span>
              <Segmented value={show.videoWall.mode || 'video'} onChange={(v) => setShow((s) => ({ ...s, videoWall: s.videoWall ? { ...s.videoWall, mode: v } : s.videoWall }))} options={[['video', 'Video'], ['visuals', 'Visuals'], ['black', 'Black']]} />
              <WallNow target={show.videoWall.brightness ?? 1}>{(now) => <Slider value={now} onChange={(v) => setShow((s) => ({ ...s, videoWall: s.videoWall ? { ...s.videoWall, brightness: v } : s.videoWall }))} display={`${Math.round(now * 100)}`} />}</WallNow>
            </div>}
            {pointMode && <span className="mode-pill">Pointing — click the floor <button onClick={() => setPointMode(false)}>Done</button></span>}
            <Button size="sm" variant="ghost" onClick={() => L.go('stage')}><Pencil size={13} />Edit rig</Button>
            <Button size="sm" variant="ghost" title="Open the stage on another monitor or a TV — it follows this window" onClick={() => { if (!window.open('/?screen=stage', 'lumen-screen-stage', 'popup,width=1280,height=760')) L.notify('Allow pop-ups for Kinelight to open a second screen'); }}><MonitorUp size={13} />Second screen</Button>
          </StageView>
          </div>}
          {ctlView === 'split' && <div className="stage-split-cam"><CamPanel followed={followedIds} onPick={pickPerson} /></div>}
          <TimelineDrawer />
          {show.fixtures.length > 0 && !show.fixtures.some((f) => f.position) && <div className="stage-empty-cta"><strong>Your rig is empty</strong><span>Drag your fixtures onto the stage to see and select them here.</span><Button onClick={() => L.go('stage')}>Open the rig editor</Button></div>}
        </div>
        {/* The lights panel stays put; with nothing selected it says how to pick lights (so the stage doesn't jump about). */}
        {editing ? <ProgrammerPanel pointMode={pointMode} setPointMode={setPointMode} />
          : <aside className="programmer prog-empty"><div className="prog-empty-msg"><MousePointerClick size={20} /><strong>No lights selected</strong><span>Click lights on the stage, or a group above, to set their colour, position and beam here.</span></div></aside>}
      </div>

      <ShowBar />

      <div className={'playback-strip' + (stripMin ? ' min' : '')}>
        <button className="strip-tab" onClick={() => setStripMin(!stripMin)} aria-expanded={!stripMin} title={stripMin ? 'Show the faders, GO and cues' : 'Tuck the bottom row away'}>{stripMin ? '▴ Faders, GO & cues' : '▾'}</button>
        <Fold id="faders" title="Master faders">
        <div className="masters">
          <div className="fader-menu" onContextMenu={(e) => L.openMenu(e, 'Grand master', masterMenu(L))}><Fader label="Master" value={show.grandMaster} color="#e7e9e4" onChange={(v) => setShow((s) => ({ ...s, grandMaster: v }))} /></div>
          {show.videoWall && <div className="fader-menu" onContextMenu={(e) => L.openMenu(e, 'Video wall', [{ label: 'Video wall full', run: () => setShow((s) => (s.videoWall ? { ...s, videoWall: { ...s.videoWall, brightness: 1 } } : s)) }, { label: 'Video wall out', run: () => setShow((s) => (s.videoWall ? { ...s, videoWall: { ...s.videoWall, brightness: 0 } } : s)) }])}>
            <WallNow target={show.videoWall.brightness ?? 1}>{(now, fading) => <Fader label="Video wall" color="#2dd4bf" value={now} target={fading ? show.videoWall?.brightness ?? 1 : undefined} onChange={(v) => setShow((s) => (s.videoWall ? { ...s, videoWall: { ...s.videoWall, brightness: v } } : s))} />}</WallNow>
          </div>}
          {show.videoMap && <div className="fader-menu" onContextMenu={(e) => L.openMenu(e, 'Video map', [{ label: 'Video mapping…', run: () => L.go('videomap') }, { label: 'Video map full', run: () => setShow((s) => ({ ...s, videoMap: s.videoMap ? { ...s.videoMap, amount: 1 } : s.videoMap })) }, { label: 'Video map out', run: () => setShow((s) => ({ ...s, videoMap: s.videoMap ? { ...s.videoMap, amount: 0 } : s.videoMap })) }])}>
            <Fader label="Video map" color="#c084fc" value={show.videoMap.amount} onChange={(v) => setShow((s) => ({ ...s, videoMap: s.videoMap ? { ...s.videoMap, amount: v } : s.videoMap }))} />
          </div>}
        </div>
        </Fold>
        {/* The groups' faders, in colour order, in their own box. */}
        <Fold id="groups" title="Groups">
        <div className="masters group-masters">
          {[...show.groups].sort(byColour).map((g, k, arr) => <Fragment key={g.id}>{k > 0 && arr[k - 1].color.toLowerCase() !== g.color.toLowerCase() && <i className="fader-gap" aria-hidden="true" />}<div className="fader-menu" onContextMenu={(e) => L.openMenu(e, g.name, groupMenu(L, g))}><Fader label={g.name} color={g.color} value={g.master} onChange={(v) => setShow((s) => ({ ...s, groups: s.groups.map((x) => (x.id === g.id ? { ...x, master: v } : x)) }))} /></div></Fragment>)}
          {!show.groups.length && <div className="masters-empty"><Users size={16} />Groups get a master fader here</div>}
        </div>
        </Fold>
        <HoldsPanel />
        <Fold id="go" title="GO"><CueGo /></Fold>
        <Fold id="cues" title="Cues"><CueStack /></Fold>
        {/* Blackout is in the top bar. */}
      </div>
    </div>
  );
}

/** Smoke & FX holds and the house lights, one at a time in their own column (tabs when there are both). */
function HoldsPanel() {
  const { show } = useLumen();
  const hasSfx = show.fixtures.some((f) => isSfx(f) && !isFiring(sfxConfig(f).type));
  const hasHouse = houseOf(show).channels.length > 0;
  if (!hasSfx && !hasHouse) return null;
  // Smoke & FX and the house lights, each in its own box that opens and closes.
  return <>
    {hasSfx && <Fold id="sfx" title="Smoke & FX"><div className="holds-panel"><SfxHolds /></div></Fold>}
    {hasHouse && <Fold id="house" title="House"><div className="holds-panel"><HouseQuick /></div></Fold>}
  </>;
}

/** A box along the bottom that opens and closes (an accordion, sideways), sliding in and out: its tab stays; remembered per box. */
function Fold({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  const key = `kinelight-fold-${id}`;
  const [min, setMin] = useState(() => { try { return localStorage.getItem(key) === '1'; } catch { return false; } });
  const body = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<() => void>(() => {});
  useEffect(() => onPanel(id, () => toggleRef.current()), [id]);
  const toggle = () => {
    const el = body.current, closing = !min;
    try { localStorage.setItem(key, closing ? '1' : '0'); } catch { /* ignore */ }
    if (el) {
      // Slide: from its width now to nothing (or back), then let it size itself again.
      const full = el.scrollWidth;
      el.style.width = `${closing ? full : 0}px`;
      void el.offsetWidth;
      el.style.width = `${closing ? 0 : full}px`;
      const done = () => { el.removeEventListener('transitionend', done); if (!closing) el.style.width = ''; };
      el.addEventListener('transitionend', done);
    }
    setMin(closing);
  };
  useEffect(() => { toggleRef.current = toggle; });
  return <div className={'pb-fold pb-' + id + (min ? ' min' : '')}>
    <button className="pb-fold-tab" onClick={toggle} aria-expanded={!min} title={min ? `Open ${title}` : `Close ${title}`}><span>{title}</span><b>{min ? '▸' : '◂'}</b></button>
    <div className="pb-fold-body" ref={(el) => { body.current = el; if (el && min && !el.style.width) el.style.width = '0px'; }} aria-hidden={min}>{children}</div>
  </div>;
}
