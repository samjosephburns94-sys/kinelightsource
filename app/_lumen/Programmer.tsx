'use client';
import { ChevronLeft, ChevronRight, Lightbulb, Aperture, Search, Frame, RotateCcw, Crosshair, Disc3, Eraser, Move, Palette, SlidersHorizontal, Sparkles, Sun, X, Zap } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLumen } from './context';
import { alignAll, fanFrom, mirror, panTilts, patternNames, stageOrder, type FanShape, type PanTilt } from './spread';
import { baseValues } from './engine';
import { apronOutline, directionFor, floorHit, focusTarget, stageExtent } from './geometry';
import { aimSelection, getColor, getIntensity, getPanTilt, openShutter, release, setChannelByName, setColor, setColorRole, setIntensity, setPanTilt, setRole, setRoleLevel } from './prog';
import { caps, fixtureRoles, kindLabels, rgbToHex } from './roles';
import ColorWheel from './ColorWheel';
import EffectsPanel from './EffectsPanel';
import HomeBar from './HomeBar';
import { GoboPrismCard, hasWheels, WheelChannels, WheelColorPicker } from './WheelCards';
import PaletteBar from './PaletteBar';
import { recordPalette } from './palettes';
import { searchGels, type Gel } from './gels';
import { FRAME, framingOf, framingState, openFraming, setBlade, setFramingRotation } from './framing';
import { clearRefs } from './palettes';
import { defaultTracking, followWith, stopFollowing, usePeopleIds, useTrackedGroups } from './followspots';
import { bodyParts, personColor, type BodyPart } from './tracking';
import type { ChanRange, Fixture, Programmer, Role, Vec3 } from './types';
import { Button, Empty, Segmented, Slider } from './ui';

const swatches: [string, string][] = [['White', '#ffffff'], ['Red', '#ff0000'], ['Orange', '#ff6a00'], ['Yellow', '#ffee00'], ['Green', '#00ff3c'], ['Cyan', '#00e5ff'], ['Blue', '#0040ff'], ['Magenta', '#ff00d4']];
/** The beam's shape, in the Beam tab: whichever of these the selected lights have. */
const beamRoles: [Role, string][] = [['zoom', 'Zoom'], ['focus', 'Focus'], ['iris', 'Iris'], ['frost', 'Frost']];
const focusPresets: [string, string, string][] = [['centre', 'Centre', 'Centre stage'], ['downstage', 'DS centre', 'Downstage centre'], ['left', 'SL side', 'Stage left — the right of the plan, as the audience sees it'], ['right', 'SR side', 'Stage right — the left of the plan'], ['cross', 'Cross', 'Each light crosses to the mirror spot on the other side'], ['crisscross', 'Crisscross', 'Neighbours alternate sides, making X shapes'], ['fan', 'Fan out', 'Spread evenly across the stage, left to right'], ['audience', 'Audience', 'Sweep the audience']];

type AttrTab = 'color' | 'gobo' | 'position' | 'beam' | 'fx' | 'channels';

export default function ProgrammerPanel({ pointMode, setPointMode }: { pointMode: boolean; setPointMode: (b: boolean) => void }) {
  const L = useLumen();
  const { selectedFixtures: sel, prog, setProg } = L;
  const [tab, setTab] = useState<AttrTab>('color');
  const [fan, setFan] = useState(0);
  const [posFan, setPosFan] = useState(0);
  const [padMode, setPadMode] = useState<'stage' | 'pantilt'>('stage');
  const lastTarget = useRef<Vec3 | null>(null);
  // [ and ] step through the attribute tabs from the keyboard.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || (t && (t.tagName === 'INPUT' && !['checkbox', 'range', 'radio', 'button', 'color'].includes((t as HTMLInputElement).type) || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT'))) return;
      if (e.key !== '[' && e.key !== ']') return;
      const list = [...document.querySelectorAll<HTMLButtonElement>('.attr-tabs [role="tab"]')]; if (!list.length) return;
      const i = list.findIndex((b) => b.getAttribute('aria-selected') === 'true');
      list[(i + (e.key === ']' ? 1 : -1) + list.length) % list.length].click();
      e.preventDefault();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  const movers = useMemo(() => sel.filter((f) => caps(f).hasPosition), [sel]);
  const ctoFx = useMemo(() => sel.filter((f) => fixtureRoles(f).includes('cto')), [sel]);
  const colored = useMemo(() => sel.filter((f) => caps(f).hasColor), [sel]);
  const zoomable = useMemo(() => sel.filter((f) => caps(f).zoom.length), [sel]);
  const strobes = useMemo(() => sel.filter((f) => caps(f).strobe.length), [sel]);
  const extraRoles = useMemo(() => (['amber', 'uv', 'lime'] as Role[]).filter((r) => colored.some((f) => caps(f).color[r] && caps(f).hasRGB)), [colored]);

  if (!sel.length) {
    return (
      <aside className="programmer">
        <Empty icon={<Move size={20} />} title="Nothing selected" text="Tap a group above, tap a light on the stage, or drag a box around several lights.">
          <div className="hint-keys"><kbd>⇧</kbd> click adds · <kbd>Esc</kbd> clears · <kbd>Delete</kbd> releases · <kbd>?</kbd> all shortcuts</div>
        </Empty>
      </aside>
    );
  }

  const first = sel[0];
  const tabs = ([
    ['color', 'Colour', Palette, colored.length > 0 || hasWheels(sel, 'colorWheel') || ctoFx.length > 0],
    ['gobo', 'Gobo', Aperture, hasWheels(sel, 'gobo') || hasWheels(sel, 'prism')],
    ['position', 'Position', Move, movers.length > 0],
    ['beam', 'Beam', Zap, zoomable.length > 0 || strobes.length > 0 || sel.some((f) => framingOf(f) || fixtureRoles(f).some((r) => r === 'focus' || r === 'iris' || r === 'frost'))],
    ['fx', 'Effects', Sparkles, true],
    ['channels', 'Channels', SlidersHorizontal, true],
  ] as [AttrTab, string, typeof Palette, boolean][]).filter((t) => t[3]);
  const shown: AttrTab = tabs.some((t) => t[0] === tab) ? tab : tabs[0][0];
  const intensity = getIntensity(first, prog);
  const color = colored.length ? getColor(colored[0], prog) : [1, 1, 1] as [number, number, number];
  const pt = movers.length ? getPanTilt(movers[0], prog) : { pan: 0.5, tilt: 0.5 };
  const kinds = Array.from(new Set(sel.map((f) => kindLabels[f.kind])));

  // Presets work in left-to-right stage order, so fans and crosses go the way they look on the plan.
  const ordered = [...sel].sort((a, b) => (a.position?.x ?? 0) - (b.position?.x ?? 0) || a.fid - b.fid);
  // Changing an attribute by hand unlinks it from any palette.
  const setColorProg = (fn: (p: Programmer) => Programmer) => setProg((p) => clearRefs(fn(p), colored, 'color'));
  const setPosProg = (fn: (p: Programmer) => Programmer) => setProg((p) => clearRefs(fn(p), movers, 'position'));
  const setBeamProg = (fn: (p: Programmer) => Programmer) => setProg((p) => clearRefs(fn(p), sel, 'beam'));
  // Buttons (swatches, gels, level presets) fade over the preset fade time; sliders and the wheel stay instant.
  const fadeColorProg = (fn: (p: Programmer) => Programmer) => L.fadeProg((p) => clearRefs(fn(p), colored, 'color'));
  const aimMovers = (target: Vec3, spread: number) => {
    lastTarget.current = target;
    const list = ordered.filter((f) => caps(f).hasPosition);
    const { xMin, xMax } = stageExtent(L.show);
    const r = aimSelection(L.show, prog, list, (_f, i, n) => ({ x: target.x + (n > 1 ? (i / (n - 1) - 0.5) * spread * (xMax - xMin) : 0), y: 0, z: target.z }));
    setProg(() => clearRefs(r.prog, list, 'position'));
  };
  const point = (name: string) => {
    // Number fixtures left to right within their own bar, so each row fans and crisscrosses on its own.
    const rowOf = (f: Fixture) => f.trussId || `z${Math.round((f.position?.z ?? 0) * 2)}`;
    const rows = new Map<string, Fixture[]>();
    for (const f of ordered) { const k = rowOf(f); if (!rows.has(k)) rows.set(k, []); rows.get(k)!.push(f); }
    const r = aimSelection(L.show, prog, ordered, (f) => { const row = rows.get(rowOf(f))!; return focusTarget(name, L.show, row.indexOf(f), row.length, f.position?.x || 0); });
    setProg(() => clearRefs(r.prog, ordered, 'position'));
    if (r.show !== L.show) L.setShow(() => r.show);
    L.notify(r.missed ? `${r.missed} fixture${r.missed > 1 ? 's' : ''} can't reach that` : `Focused ${sel.length} fixture${sel.length > 1 ? 's' : ''}: ${focusPresets.find((p) => p[0] === name)?.[1]}`);
  };

  return (
    <aside className="programmer">
      <div className="prog-head" onContextMenu={(e) => L.openMenu(e, sel.length === 1 ? first.name : `${sel.length} lights`, [
        ...(sel.length === 1 ? [{ label: 'Open fixture…', run: () => L.openFixture(first.id) }, 'sep' as const] : []),
        { label: L.highlightOn ? 'Highlight off' : 'Highlight', hint: 'U', run: L.toggleHighlight },
        { label: 'Next light', hint: 'N', run: () => L.stepLight(1) }, { label: 'Previous light', hint: '⇧N', run: () => L.stepLight(-1) },
        'sep',
        { label: 'Odd', run: () => L.selectPattern('odd') }, { label: 'Even', run: () => L.selectPattern('even') },
        'sep',
        { label: 'Release to home', run: () => { setProg((p) => release(p, sel)); L.notify('Released to home'); } },
        { label: 'Clear selection', hint: 'Esc', run: () => L.select([]) },
      ])}>
        <div>
          <strong>{sel.length === 1 ? <button className="link-btn prog-open" onClick={() => L.openFixture(first.id)} title="Open this fixture — channels, flips, details">{first.fid} · {first.name}{(first.invertPan || first.invertTilt || Object.keys(first.out || {}).length > 0) && <span className="fix-badge">FLIP</span>}</button> : `${sel.length} fixtures`}</strong>
          <small>{sel.length === 1 ? `${first.manufacturer} ${first.model}` : kinds.join(' · ')}</small>
        </div>
        <div className="hl-group" role="group" aria-label="Highlight and step through lights">
          <button className="icon-btn hl-step" title="Previous light (⇧N)" aria-label="Previous light" onClick={() => L.stepLight(-1)}><ChevronLeft size={15} /></button>
          <button className={'icon-btn hl-btn' + (L.highlightOn ? ' on' : '')} title="Highlight — full open white to find them (U)" aria-pressed={L.highlightOn} onClick={L.toggleHighlight}><Lightbulb size={15} /></button>
          <button className="icon-btn hl-step" title="Next light (N)" aria-label="Next light" onClick={() => L.stepLight(1)}><ChevronRight size={15} /></button>
        </div>
        <button className={'prog-clear' + (L.progDirty ? ' on' : '')} title="Clear the programmer: throw away what you've set by hand and go back to what the cues are running (the cues keep going), and deselect" onClick={L.clearProgrammer}>Clear</button>
        <button className="icon-btn" title="Release to home values (Delete)" onClick={() => { setProg((p) => release(p, sel)); L.notify('Released to home'); }}><Eraser size={15} /></button>
        <button className="icon-btn" title="Clear selection (Esc)" onClick={() => L.select([], 'replace')}><X size={15} /></button>
      </div>
      {(sel.length > 1 || L.selection.length > 0) && <div className="sel-patterns" role="group" aria-label="Pick from the selection">
        {patternNames.map(([k, label, hint]) => <button key={k} title={hint} onClick={() => L.selectPattern(k)}>{label}</button>)}
      </div>}
      {/* Intensity is always here; everything else is one tap away in the attribute tabs. */}
      <section className="prog-dimmer">
        <div className="pd-top"><Sun size={14} /><strong>{Math.round(intensity * 100)}%</strong>
          {sel.some((f) => !caps(f).intensity.length && caps(f).hasColor) && <span className="pd-virtual" title="These lights have no dimmer channel, so Kinelight gives them a virtual dimmer that scales their colour">Virtual dimmer</span>}
          <div className="quick-row">{[0, 0.25, 0.5, 0.75, 1].map((v) => <button key={v} className={Math.abs(intensity - v) < 0.01 ? 'active' : ''} title={v === 1 ? 'Full (F)' : v === 0 ? 'Out (O)' : v === 0.5 ? 'Half (H)' : `${v * 100}%`} onClick={() => L.fadeProg((p) => setIntensity(p, sel, v, fan))}>{v === 1 ? 'Full' : v === 0 ? 'Out' : `${v * 100}`}</button>)}</div>
        </div>
        <Slider value={intensity} onChange={(v) => setProg((p) => setIntensity(p, sel, v, fan))} display="" />
        {sel.length > 1 && <Slider label="Fan" value={fan} min={-1} max={1} step={0.01} onChange={(v) => { setFan(v); setProg((p) => setIntensity(p, sel, intensity, v)); }} display={fan === 0 ? 'off' : `${Math.round(fan * 100)}`} />}
      </section>

      <nav className="attr-tabs" role="tablist" aria-label="Attributes ([ and ] to switch)">{tabs.map(([k, label, Icon]) => <button key={k} role="tab" aria-selected={shown === k} className={shown === k ? 'active' : ''} onClick={() => setTab(k)} title={`${label} ([ / ])`}><Icon size={15} /><span>{label}</span></button>)}</nav>

      {shown === 'color' && <div className="prog-scroll">
        <HomeBar part="color" fixtures={sel} />
        {colored.length > 0 && <section className="prog-card">
          <h3><Palette size={14} />Colour <i className="color-chip" style={{ background: rgbToHex(color) }} /></h3>
          <div className="color-row">
            <ColorWheel rgb={color} onChange={(rgb) => setColorProg((p) => setColor(p, colored, rgb))} />
            <div className="swatches">{swatches.map(([name, hex]) => <button key={name} title={name} style={{ background: hex }} onClick={() => fadeColorProg((p) => setColor(p, colored, hexRgb(hex)))} onContextMenu={(e) => L.openMenu(e, name, [
              { label: `${name} (fade)`, run: () => fadeColorProg((p) => setColor(p, colored, hexRgb(hex))) },
              { label: `${name} now (no fade)`, run: () => setColorProg((p) => setColor(p, colored, hexRgb(hex))) },
              { label: 'On every other light', hint: '1st, 3rd, 5th… of the selection', run: () => setColorProg((p) => setColor(p, colored.filter((_, i) => i % 2 === 0), hexRgb(hex))) },
              'sep',
              { label: 'Save as a colour palette', run: () => { const next = setColor(L.prog, colored, hexRgb(hex)); const pal = recordPalette('color', name, L.show, next, colored, null); L.setShow((s0) => ({ ...s0, palettes: [...(s0.palettes || []), pal] })); L.setProg(() => next); L.notify(`${name} saved in My colours`); } },
            ])} />)}</div>
          </div>
          <div className="gel-head">My colours</div>
          <PaletteBar kind="color" fixtures={colored} />
          <GelSearch onPick={(g) => { fadeColorProg((p) => setColor(p, colored, hexRgb(g.hex))); L.notify(`${g.maker} ${g.code} ${g.name}`); }} />
          {extraRoles.map((role) => {
            const f = colored.find((x) => caps(x).color[role])!;
            const i = caps(f).color[role]![0];
            return <Slider key={role} label={role === 'uv' ? 'UV' : role[0].toUpperCase() + role.slice(1)} value={(baseValues(f, prog)[i] || 0) / 255} onChange={(v) => setColorProg((p) => setColorRole(p, colored, role, Math.round(v * 255)))} display={`${Math.round(((baseValues(f, prog)[i] || 0) / 255) * 100)}`} />;
          })}
        </section>}

        {ctoFx.length > 0 && <section className="prog-card">
          <h3><Sun size={14} />Colour temperature</h3>
          {(() => {
            const f = ctoFx[0], i = fixtureRoles(f).indexOf('cto'), vals = baseValues(f, prog);
            const level = ((vals[i] || 0) * 256 + (fixtureRoles(f)[i + 1] === 'fine' ? vals[i + 1] || 0 : 0)) / 65535;
            return <>
              <Slider label={f.channelNames[i] || 'CTO'} value={level} step={0.001} onChange={(v) => setColorProg((p) => setRoleLevel(p, ctoFx, 'cto', v))} display={`${Math.round(level * 100)}%`} />
              {(f.ranges?.[i]?.length ?? 0) > 1 && <ChannelFader f={f} i={i} name={f.channelNames[i]} value={vals[i] || 0} onChange={(n) => setColorProg((p) => setChannelByName(p, ctoFx, f.channelNames[i], n))} />}
            </>;
          })()}
        </section>}

        {hasWheels(sel, 'colorWheel') && <section className="prog-card">
          <h3><Disc3 size={14} />Colour wheel</h3>
          <WheelColorPicker fixtures={sel} />
          <WheelChannels fixtures={sel} roles={['colorWheel']} />
        </section>}
      </div>}

      {shown === 'gobo' && <div className="prog-scroll">
        <HomeBar part="gobo" fixtures={sel} />
        <section className="prog-card">
          <GoboPrismCard fixtures={sel} />
        </section>
      </div>}

      {shown === 'position' && <div className="prog-scroll">
        <HomeBar part="position" fixtures={sel} />
        {movers.length > 0 && <section className="prog-card">
          <h3><Move size={14} />Position <small>{movers.length} moving</small></h3>
          <Segmented value={padMode} onChange={setPadMode} options={[['stage', 'Stage map'], ['pantilt', 'Pan / tilt']]} />
          {padMode === 'stage'
            ? <StagePad movers={movers} spread={posFan} onAim={(target, spread) => aimMovers(target, spread)} />
            : <XYPad pan={pt.pan} tilt={pt.tilt} onChange={(pan, tilt) => setPosProg((p) => setPanTilt(p, movers, pan, tilt, posFan))} />}
          {movers.length > 1 && <Slider label="Spread" value={posFan} min={padMode === 'stage' ? 0 : -0.4} max={padMode === 'stage' ? 1 : 0.4} step={0.005} onChange={(v) => { setPosFan(v); if (padMode === 'stage') { if (lastTarget.current) aimMovers(lastTarget.current, v); } else setPosProg((p) => setPanTilt(p, movers, pt.pan, pt.tilt, v)); }} display={posFan === 0 ? 'off' : `${Math.round(Math.abs(posFan) * (padMode === 'stage' ? 100 : 250))}`} />}
          <Button variant={pointMode ? 'accent' : 'outline'} className="wide" onClick={() => setPointMode(!pointMode)}><Crosshair size={15} />{pointMode ? 'Click the stage floor…' : 'Point at a spot on stage'}</Button>
          <div className="preset-grid">{focusPresets.map(([k, label, hint]) => <button key={k} title={hint} onClick={() => point(k)}>{label}</button>)}</div>
          <PaletteBar kind="position" fixtures={sel} target={() => lastTarget.current} />
        </section>}
        {movers.length > 0 && <section className="prog-card">
          <h3><Move size={14} />Pan &amp; tilt</h3>
          <Slider label="Pan" value={pt.pan} step={0.0005} onChange={(v) => setPosProg((p) => setPanTilt(p, movers, v, pt.tilt, padMode === 'pantilt' ? posFan : 0))} display={`${Math.round((pt.pan - 0.5) * (movers[0].panRange || 540))}°`} />
          <Slider label="Tilt" value={pt.tilt} step={0.0005} onChange={(v) => setPosProg((p) => setPanTilt(p, movers, pt.pan, v, padMode === 'pantilt' ? posFan : 0))} display={`${Math.round((pt.tilt - 0.5) * (movers[0].tiltRange || 270))}°`} />
          <div className="button-row"><Button size="sm" variant="outline" onClick={() => setPosProg((p) => setPanTilt(p, movers, 0.5, 0.5, 0))}>Centre</Button></div>
          <PositionChannels fixtures={movers} />
        </section>}
        {movers.length > 1 && <FanMirrorCard key={movers.map((f) => f.id).join()} movers={movers} />}
        {movers.length > 0 && <FollowCard movers={movers} />}
        {movers.length === 0 && <section className="prog-card compact">
          <h3><Crosshair size={14} />Focus</h3>
          <Button variant={pointMode ? 'accent' : 'outline'} className="wide" onClick={() => setPointMode(!pointMode)}><Crosshair size={15} />{pointMode ? 'Click the stage floor…' : 'Focus on a spot on stage'}</Button>
          <PaletteBar kind="position" fixtures={sel} />
        </section>}
      </div>}

      {shown === 'beam' && <div className="prog-scroll">
        <HomeBar part="beam" fixtures={sel} />
        {sel.some((f) => framingOf(f)) && <FramingCard fixtures={sel.filter((f) => framingOf(f))} />}
        <section className="prog-card">
          <PaletteBar kind="beam" fixtures={sel.filter((f) => caps(f).zoom.length || caps(f).strobe.length)} />
          {beamRoles.map(([role, label]) => {
            const on = sel.filter((f) => fixtureRoles(f).includes(role));
            if (!on.length) return null;
            const f = on[0], i = fixtureRoles(f).findIndex((r, k) => r === role && !/auto/i.test(f.channelNames[k] || '')), vals = baseValues(f, prog);
            if (i < 0) return null;
            const level = ((vals[i] || 0) * 256 + (fixtureRoles(f)[i + 1] === 'fine' ? vals[i + 1] || 0 : 0)) / 65535;
            const deg = role === 'zoom' && f.beam && f.beam[0] !== f.beam[1] ? ` · ${Math.round(f.beam[0] + level * (f.beam[1] - f.beam[0]))}°` : '';
            return <Slider key={role} label={label} value={level} step={0.001} onChange={(v) => setBeamProg((p) => setRoleLevel(p, on, role, v))} display={`${Math.round(level * 100)}%${deg}`} />;
          })}
          {strobes.some((f) => f.ranges?.[caps(f).strobe[0]]?.length) ? <WheelChannels fixtures={strobes} roles={['strobe']} /> : strobes.length > 0 && <div className="strobe-row">
            <Slider label="Strobe" value={(baseValues(strobes[0], prog)[caps(strobes[0]).strobe[0]] || 0) / 255} onChange={(v) => setBeamProg((p) => setRole(p, strobes, 'strobe', Math.round(v * 255)))} display={`${baseValues(strobes[0], prog)[caps(strobes[0]).strobe[0]] || 0}`} />
            <Button size="sm" variant="outline" onClick={() => setBeamProg((p) => openShutter(p, strobes))}>Open</Button>
          </div>}
        </section>
      </div>}

      {shown === 'fx' && <EffectsPanel fixtures={ordered} />}

      {shown === 'channels' && <ChannelFaders />}
    </aside>
  );
}

/**
 * Framing shutters: the gate (square) and the beam (circle) with the four blades round it. Drag either end of a blade
 * to push it in or pull it out (the two ends make its angle), or the middle to move the whole blade. Turn the whole
 * system with the slider.
 */
function FramingCard({ fixtures }: { fixtures: Fixture[] }) {
  const { prog, setProg, notify } = useLumen();
  const st = framingState(fixtures[0], prog);
  if (!st) return null;
  // (The picture's measurements are shared with the 3D view, which cuts the beam the same way.)
  const { G0, G1, C, REACH, BEAM, OVER } = FRAME, rotDeg = (st.rot ?? 0) * FRAME.TURN;
  const sideOf = (n: number) => ((n - 1) % 4) * 90;
  const drag = (n: number, which: 'a' | 'b' | 'both', e: React.PointerEvent<SVGElement>) => {
    e.preventDefault(); e.stopPropagation();
    const svg = (e.currentTarget as SVGElement).ownerSVGElement!;
    const start = st.blades.find((b) => b.n === n)!.ends;
    const depthAt = (cx: number, cy: number) => {
      const r = svg.getBoundingClientRect();
      const x = ((cx - r.left) / r.width) * 240 - C, y = ((cy - r.top) / r.height) * 240 - C;
      const ang = -(rotDeg + sideOf(n)) * Math.PI / 180;
      const ly = x * Math.sin(ang) + y * Math.cos(ang) + C;
      return Math.max(0, Math.min(1, (ly - G0) / REACH));
    };
    const d0 = depthAt(e.clientX, e.clientY);
    const move = (ev: PointerEvent) => {
      const d = depthAt(ev.clientX, ev.clientY);
      const ends: [number, number] = which === 'a' ? [d, start[1]] : which === 'b' ? [start[0], d] : [Math.max(0, Math.min(1, start[0] + d - d0)), Math.max(0, Math.min(1, start[1] + d - d0))];
      setProg((p) => setBlade(p, fixtures, n, ends));
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  return (
    <section className="prog-card framing-card">
      <h3><Frame size={14} />Framing<small>{fixtures.length} light{fixtures.length > 1 ? 's' : ''}</small><button className="fx-off" onClick={() => { setProg((p) => openFraming(p, fixtures)); notify('Blades out'); }}><RotateCcw size={11} />Open</button></h3>
      <svg className="framing-svg" viewBox="0 0 240 240" role="img" aria-label="Framing shutters: drag a blade's ends to push it in">
        <rect x={G0} y={G0} width={G1 - G0} height={G1 - G0} rx={6} className="fr-gate" />
        <circle cx={C} cy={C} r={BEAM} className="fr-beam" />
        <g transform={`rotate(${rotDeg} ${C} ${C})`}>
          {st.blades.map((b) => {
            const [a, bb] = b.ends, ya = G0 + a * REACH, yb = G0 + bb * REACH;
            return <g key={b.n} transform={`rotate(${sideOf(b.n)} ${C} ${C})`} className={'fr-blade' + (a > 0.01 || bb > 0.01 ? ' in' : '')}>
              <polygon points={`${G0 - OVER},${G0 - OVER} ${G1 + OVER},${G0 - OVER} ${G1 + OVER},${yb} ${G0 - OVER},${ya}`} onPointerDown={(e) => drag(b.n, 'both', e)} />
              <line x1={G0 - OVER} y1={ya} x2={G1 + OVER} y2={yb} />
              <circle cx={G0 + 18} cy={ya + (yb - ya) * (32 / (G1 - G0 + 2 * OVER))} r={9} className="fr-handle" onPointerDown={(e) => drag(b.n, 'a', e)}><title>{`Blade ${b.n}, end A`}</title></circle>
              <circle cx={G1 - 18} cy={yb - (yb - ya) * (32 / (G1 - G0 + 2 * OVER))} r={9} className="fr-handle" onPointerDown={(e) => drag(b.n, 'b', e)}><title>{`Blade ${b.n}, end B`}</title></circle>
              <text x={C} y={Math.min(ya, yb) - 4 > G0 ? (ya + yb) / 2 - 6 : G0 - 2} className="fr-label">{b.n}</text>
            </g>;
          })}
        </g>
      </svg>
      {st.rot != null && <Slider label="Rotate" value={st.rot} min={-1} max={1} step={0.01} onChange={(v) => setProg((p) => setFramingRotation(p, fixtures, v))} display={`${Math.round((st.rot ?? 0) * FRAME.TURN)}°`} />}
      <p className="muted-note">Drag a blade&apos;s ends to push it in and angle it, or its middle to move it all. The angle on the turn is approximate.</p>
    </section>
  );
}

/** Search the LEE and Rosco filter books by number or name, and put the colour on the selected lights. */
function GelSearch({ onPick }: { onPick: (g: Gel) => void }) {
  const [q, setQ] = useState('');
  const hits = useMemo(() => searchGels(q), [q]);
  return (
    <div className="gel-search">
      <div className="gel-head">LEE &amp; Rosco filters</div>
      <label className="gel-input"><Search size={13} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a number or name — 106, R27, congo, lee lavender" aria-label="Search LEE and Rosco filters" onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && hits[0]) onPick(hits[0]); if (e.key === 'Escape') setQ(''); }} />{q && <button className="icon-btn" onClick={() => setQ('')} aria-label="Clear"><X size={12} /></button>}</label>
      {q.trim() && (hits.length ? <div className="gels">{hits.map((g) => <button key={g.maker + g.code} title={`${g.maker} ${g.code} ${g.name} (on-screen colour is approximate)`} onClick={() => onPick(g)}><i style={{ background: g.hex }} /><b>{g.maker === 'LEE' ? 'L' : ''}{g.code}</b> {g.name}</button>)}</div> : <p className="muted-note">No LEE or Rosco filter matches “{q}”.</p>)}
    </div>
  );
}

function hexRgb(hex: string): [number, number, number] {
  return [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255];
}

const roleNames: Partial<Record<Role, string>> = {
  intensity: 'Dimmer', intensityFine: 'Dimmer fine', red: 'Red', green: 'Green', blue: 'Blue', white: 'White', amber: 'Amber', uv: 'UV', lime: 'Lime', cyan: 'Cyan', magenta: 'Magenta', yellow: 'Yellow', cto: 'CTO',
  pan: 'Pan', panFine: 'Pan fine', tilt: 'Tilt', tiltFine: 'Tilt fine', speed: 'Speed', strobe: 'Shutter', zoom: 'Zoom', focus: 'Focus', iris: 'Iris', frost: 'Frost', prism: 'Prism', gobo: 'Gobo wheel',
  goboRotation: 'Gobo rotation', colorWheel: 'Colour wheel', spin: 'Spin', control: 'Control', fine: 'Fine',
};
const roleTint: Partial<Record<Role, string>> = { red: '#ef4444', green: '#22c55e', blue: '#3b82f6', white: '#e5e7eb', amber: '#f59e0b', uv: '#8b5cf6', lime: '#a3e635', cyan: '#22d3ee', magenta: '#e879f9', yellow: '#facc15', cto: '#fdba74' };

/** What a channel value means, from the fixture profile: the named range it falls in, a degree, or a percentage. */
function meaning(f: Fixture, i: number, v: number): string {
  const range = f.ranges?.[i]?.find((r) => v >= r.d[0] && v <= r.d[1]);
  if (range) return range.l;
  const role = fixtureRoles(f)[i];
  if (role === 'pan') return `${Math.round((v / 255 - 0.5) * (f.panRange || 540))}°`;
  if (role === 'tilt') return `${Math.round((v / 255 - 0.5) * (f.tiltRange || 270))}°`;
  if (role === 'zoom' && f.beam) return `${Math.round(f.beam[0] + (v / 255) * (f.beam[1] - f.beam[0]))}°`;
  if (role === 'fine' || role === 'panFine' || role === 'tiltFine' || role === 'intensityFine' || role === 'generic' || role === 'control') return '';
  return `${Math.round((v / 255) * 100)}%`;
}

/** On Position: pan / tilt spin, movement speed and any other movement channel, each with its settings as buttons. */
/** Fan the moving lights out from where they are (in a line or out from the middle), mirror one side onto the other, or line them all up. */
function FanMirrorCard({ movers }: { movers: Fixture[] }) {
  const L = useLumen();
  const ordered = useMemo(() => stageOrder(L.show, movers), [L.show, movers]);
  const [shape, setShape] = useState<FanShape>('line');
  const [amt, setAmt] = useState({ pan: 0, tilt: 0 });
  // Each drag fans from where the lights were when it started.
  const start = useRef<{ base: Map<number, PanTilt>; pan: number; tilt: number } | null>(null);
  const grab = () => { start.current = { base: panTilts(L.prog, ordered), pan: amt.pan, tilt: amt.tilt }; };
  const set = (pan: number, tilt: number) => {
    if (!start.current) grab();
    const s0 = start.current!;
    setAmt({ pan, tilt });
    L.setProg((p) => clearRefs(fanFrom(p, ordered, s0.base, pan - s0.pan, tilt - s0.tilt, shape), ordered, 'position'));
  };
  const act = (fn: (p: Programmer) => Programmer, say: string) => { start.current = null; L.setProg((p) => clearRefs(fn(p), ordered, 'position')); L.notify(say); };
  return (
    <section className="prog-card fan-card" onPointerDownCapture={grab} onPointerUp={() => { start.current = null; }}>
      <h3><Move size={14} />Fan &amp; mirror <small>left → right</small></h3>
      <Segmented value={shape} onChange={(v) => { start.current = null; setShape(v); setAmt({ pan: 0, tilt: 0 }); }} options={[['line', 'End to end'], ['middle', 'From the middle']]} />
      <Slider label="Fan pan" value={amt.pan} min={-1} max={1} step={0.005} onChange={(v) => set(v, amt.tilt)} display={amt.pan === 0 ? '0' : `${amt.pan > 0 ? '+' : ''}${Math.round(amt.pan * 100)}`} />
      <Slider label="Fan tilt" value={amt.tilt} min={-1} max={1} step={0.005} onChange={(v) => set(amt.pan, v)} display={amt.tilt === 0 ? '0' : `${amt.tilt > 0 ? '+' : ''}${Math.round(amt.tilt * 100)}`} />
      <div className="button-row">
        <Button size="sm" variant="outline" title="The right-hand lights copy the left-hand ones, turned the other way" onClick={() => act((p) => mirror(p, ordered, 'left'), 'Mirrored left onto right')}>Mirror L → R</Button>
        <Button size="sm" variant="outline" title="The left-hand lights copy the right-hand ones, turned the other way" onClick={() => act((p) => mirror(p, ordered, 'right'), 'Mirrored right onto left')}>Mirror R → L</Button>
        <Button size="sm" variant="outline" title="Every light takes the left-most light's pan and tilt" onClick={() => { setAmt({ pan: 0, tilt: 0 }); act((p) => alignAll(p, ordered), 'All lined up with the first'); }}>All the same</Button>
      </div>
    </section>
  );
}

function PositionChannels({ fixtures }: { fixtures: Fixture[] }) {
  const { prog, setProg } = useLumen();
  const names: string[] = [];
  for (const f of fixtures) {
    const roles = fixtureRoles(f);
    f.channelNames.forEach((n, i) => { if ((roles[i] === 'spin' || roles[i] === 'speed' || /pan|tilt|p\/t|movement/i.test(n) && !['pan', 'tilt', 'panFine', 'tiltFine', 'fine'].includes(roles[i])) && !names.includes(n)) names.push(n); });
  }
  if (!names.length) return null;
  return <div className="channel-faders pos-channels">{names.map((name) => {
    const f = fixtures.find((x) => x.channelNames.includes(name))!, i = f.channelNames.indexOf(name);
    return <ChannelFader key={name} f={f} i={i} name={name} value={baseValues(f, prog)[i] || 0} onChange={(n) => setProg((p) => clearRefs(setChannelByName(p, fixtures, name, n), fixtures, 'position'))} />;
  })}</div>;
}

function ChannelFaders() {
  const { selectedFixtures: sel, prog, setProg } = useLumen();
  const names: string[] = [];
  for (const f of sel) for (const n of f.channelNames) if (!names.includes(n)) names.push(n);
  const shown = names.slice(0, 80);
  return (
    <div className="prog-scroll">
      <p className="muted-note">{sel.length > 1 ? 'Moving a fader sets that channel on every selected fixture that has it.' : `${sel[0].channels} channels · U${sel[0].universe + 1}.${sel[0].address}`} Tap a button to jump to that setting, or use the fader for anything in between.</p>
      <div className="channel-faders">{shown.map((name) => {
        const f = sel.find((x) => x.channelNames.includes(name))!;
        const i = f.channelNames.indexOf(name);
        const v = baseValues(f, prog)[i] || 0;
        return <ChannelFader key={name} f={f} i={i} name={name} value={v} onChange={(n) => setProg((p) => setChannelByName(p, sel, name, n))} />;
      })}</div>
    </div>
  );
}

function ChannelFader({ f, i, name, value, onChange }: { f: Fixture; i: number; name: string; value: number; onChange: (v: number) => void }) {
  const role = fixtureRoles(f)[i];
  const ranges: ChanRange[] = f.ranges?.[i] || [];
  const tint = roleTint[role] || 'var(--lime)';
  const what = meaning(f, i, value);
  const label = roleNames[role];
  return (
    <div className="chan-fader">
      <div className="cf-head">
        <span className="cf-name" title={name}>{name}</span>
        {label && label.toLowerCase() !== name.toLowerCase() && <em>{label}</em>}
        <b title={what}>{what}</b>
        <code>{value}</code>
      </div>
      <div className="cf-track" style={{ '--pct': `${(value / 255) * 100}%`, '--accent': tint } as React.CSSProperties}>
        {ranges.length > 0 && <div className="cf-ranges">{ranges.map((r, k) => <i key={k} title={`${r.l} · ${r.d[0]}–${r.d[1]}`} className={'cf-' + r.t + (value >= r.d[0] && value <= r.d[1] ? ' on' : '')} style={{ left: `${(r.d[0] / 256) * 100}%`, width: `${((r.d[1] - r.d[0] + 1) / 256) * 100}%`, ...(r.c ? { background: r.c } : {}) }} />)}</div>}
        <input type="range" min={0} max={255} step={1} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={name} aria-valuetext={what || String(value)} />
      </div>
      {ranges.length > 1 && <div className="cf-buttons">{ranges.slice(0, 48).map((r, k) => {
        const on = value >= r.d[0] && value <= r.d[1];
        return <button key={k} className={'cf-btn cf-' + r.t + (on ? ' on' : '')} title={`${r.l} · DMX ${r.d[0]}–${r.d[1]}`} onClick={() => onChange(Math.round((r.d[0] + r.d[1]) / 2))}>{r.c && <i style={{ background: r.c }} />}{r.l}</button>;
      })}</div>}
    </div>
  );
}

function XYPad({ pan, tilt, onChange }: { pan: number; tilt: number; onChange: (pan: number, tilt: number) => void }) {
  const down = (e: React.PointerEvent) => {
    const el = e.currentTarget as HTMLElement; el.setPointerCapture(e.pointerId);
    const set = (cx: number, cy: number) => { const r = el.getBoundingClientRect(); onChange(Math.max(0, Math.min(1, (cx - r.left) / r.width)), Math.max(0, Math.min(1, (cy - r.top) / r.height))); };
    set(e.clientX, e.clientY);
    const move = (ev: PointerEvent) => set(ev.clientX, ev.clientY);
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
  };
  return (
    <div className="xy-pad" onPointerDown={down} tabIndex={0} onKeyDown={(e) => {
      const st = e.shiftKey ? 0.02 : 0.005, d = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] }[e.key];
      if (!d) return; e.preventDefault(); e.stopPropagation(); onChange(Math.max(0, Math.min(1, pan + d[0])), Math.max(0, Math.min(1, tilt + d[1])));
    }} role="slider" aria-label="Pan and tilt" aria-valuenow={Math.round(pan * 100)} aria-valuetext={`Pan ${Math.round(pan * 100)}%, tilt ${Math.round(tilt * 100)}%`}>
      <div className="xy-grid" />
      <i style={{ left: `${pan * 100}%`, top: `${tilt * 100}%` }} />
      <span className="axis-x">PAN {Math.round(pan * 100)}</span><span className="axis-y">TILT {Math.round(tilt * 100)}</span>
    </div>
  );
}

/** A top-down map of the stage: drag anywhere and the selected movers aim at that spot on the floor. */
function StagePad({ movers, spread, onAim }: { movers: Fixture[]; spread: number; onAim: (target: Vec3, spread: number) => void }) {
  const { show, prog } = useLumen();
  const lastAim = useRef<Vec3 | null>(null);
  const ext = stageExtent(show);
  const pad = 1;
  const x0 = ext.xMin - pad, x1 = ext.xMax + pad, z0 = ext.zMin - 0.6, z1 = ext.zMax + 1.8;
  const px = (x: number) => ((x - x0) / (x1 - x0)) * 100, pz = (z: number) => ((z - z0) / (z1 - z0)) * 100;
  const { width, depth, apronDepth = 0 } = show.stage;
  const hits = movers.map((f) => {
    const { pan, tilt } = getPanTilt(f, prog);
    const h = floorHit(f.position || { x: 0, y: show.stage.height, z: 2 }, directionFor(f, pan, tilt), 40);
    return { id: f.id, fid: f.fid, x: h.point.x, z: h.point.z, hits: h.hits };
  });
  const down = (e: React.PointerEvent) => {
    const el = e.currentTarget as HTMLElement; el.setPointerCapture(e.pointerId);
    const set = (cx: number, cy: number) => {
      const r = el.getBoundingClientRect();
      const x = x0 + Math.max(0, Math.min(1, (cx - r.left) / r.width)) * (x1 - x0);
      const z = z0 + Math.max(0, Math.min(1, (cy - r.top) / r.height)) * (z1 - z0);
      lastAim.current = { x: Math.round(x * 4) / 4, y: 0, z: Math.round(z * 4) / 4 };
      onAim(lastAim.current, spread);
    };
    set(e.clientX, e.clientY);
    const move = (ev: PointerEvent) => set(ev.clientX, ev.clientY);
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
  };
  return (
    <div className="stage-pad" onPointerDown={down} tabIndex={0} onKeyDown={(e) => {
      // Arrow keys walk the aim point around the stage (⇧ for bigger steps).
      const st = e.shiftKey ? 1 : 0.25, d = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] }[e.key];
      if (!d) return; e.preventDefault(); e.stopPropagation();
      const c = hits.find((h) => h.hits) || { x: 0, z: -depth / 2 };
      const base = lastAim.current || { x: c.x, y: 0, z: c.z };
      const next = { x: Math.max(x0, Math.min(x1, base.x + d[0])), y: 0, z: Math.max(z0, Math.min(z1, base.z + d[1])) };
      lastAim.current = next; onAim(next, spread);
    }} role="application" aria-label="Aim the selected movers by dragging on a map of the stage" style={{ aspectRatio: `${x1 - x0} / ${z1 - z0}` }}>
      <div className="sp-deck" style={{ left: `${px(-width / 2)}%`, width: `${px(width / 2) - px(-width / 2)}%`, top: `${pz(-depth)}%`, height: `${pz(0) - pz(-depth)}%` }} />
      {apronDepth > 0 && <svg className="sp-apron" viewBox="0 0 100 100" preserveAspectRatio="none"><polygon points={apronOutline(show).map((q) => `${px(q.x)},${pz(q.z)}`).join(' ')} /></svg>}
      <span className="sp-label sp-up">UPSTAGE</span><span className="sp-label sp-aud">AUDIENCE</span><span className="sp-label sp-sr">SR</span><span className="sp-label sp-sl">SL</span>
      {movers.map((f) => f.position && <i key={'f' + f.id} className="sp-fixture" style={{ left: `${px(f.position.x)}%`, top: `${pz(f.position.z)}%` }} />)}
      {hits.map((h) => h.hits && <b key={h.id} className="sp-hit" title={`${h.fid}`} style={{ left: `${px(h.x)}%`, top: `${pz(h.z)}%` }}>{movers.length <= 8 ? h.fid : ''}</b>)}
    </div>
  );
}

/** Put the selected moving lights on a tracked person — or everyone — in one tap. */
function FollowCard({ movers }: { movers: Fixture[] }) {
  const L = useLumen();
  const { running, ids } = usePeopleIds();
  const groups = useTrackedGroups();
  const t = L.show.tracking || defaultTracking(L.show);
  const spot = t.spots.find((s) => s.enabled && movers.some((m) => s.fixtureIds.includes(m.id)));
  const [part, setPart] = useState<BodyPart>(spot?.part || 'body');
  const follow = (target: Parameters<typeof followWith>[2]) => {
    const gName = groups.find((g) => g[0] === target.groupId)?.[1] || '';
    L.setShow((s) => ({ ...s, tracking: followWith(s.tracking || defaultTracking(s), movers.map((m) => m.id), { part, ...target }, gName) }));
    // A follow spot that's switched off is no use — bring dark lights up to full.
    const dark = movers.filter((m) => getIntensity(m, L.prog) < 0.05);
    if (dark.length) L.setProg((p) => setIntensity(p, dark, 1));
    L.notify(target.mode === 'person' ? `${movers.length} light${movers.length > 1 ? 's' : ''} following #${target.personId}` : target.mode === 'auto' ? 'Shared out across everyone on stage' : target.mode === 'group' ? `Following ${gName}${movers.length > 1 ? ' — shared across its people' : ''}` : 'Following the middle of everyone');
  };
  const now = spot ? (spot.mode === 'person' ? `#${spot.personId}` : spot.mode === 'auto' ? 'everyone' : spot.mode === 'group' ? groups.find((g) => g[0] === spot.groupId)?.[1] || 'a group' : 'the middle') : null;
  return (
    <section className="prog-card follow-card">
      <h3><Crosshair size={14} />Follow{now && <small>now: {now} · {bodyParts.find((b) => b[0] === (spot!.part || 'body'))?.[1].toLowerCase()}</small>}</h3>
      {!running ? <p className="muted-note">Camera tracking is off. Start it on the Tracking screen (⌥9) — a live camera, or the loaded piece’s rehearsal video — then put lights on people from here.</p> : <>
        <div className="follow-people">
          {ids.map((id) => <button key={id} className={spot?.mode === 'person' && spot.personId === id ? 'active' : ''} style={{ '--pc': personColor(id) } as React.CSSProperties} onClick={() => follow({ mode: 'person', personId: id })}><i className="pc-dot" />#{id}</button>)}
          {!ids.length && <span className="muted-note">Nobody in view yet</span>}
          <button className={'fp-all' + (spot?.mode === 'auto' ? ' active' : '')} onClick={() => follow({ mode: 'auto' })} title="Share these lights out across everyone, left to right">Everyone</button>
          <button className={'fp-all' + (spot?.mode === 'centre' ? ' active' : '')} onClick={() => follow({ mode: 'centre' })} title="Aim at the middle of everyone on stage">Middle</button>
        </div>
        {groups.length > 0 && <div className="follow-people follow-groups">
          {groups.map(([gid, name, color]) => <button key={gid} className={spot?.mode === 'group' && spot.groupId === gid ? 'active' : ''} style={{ '--pc': color } as React.CSSProperties} onClick={() => follow({ mode: 'group', groupId: gid })} title="Follow this group as it moves — several lights are shared across its people"><i className="pc-dot sq" />{name}</button>)}
        </div>}
        <div className="part-row">{bodyParts.map(([k, label]) => <button key={k} className={part === k ? 'active' : ''} onClick={() => { setPart(k); if (spot) L.setShow((s) => ({ ...s, tracking: { ...(s.tracking || defaultTracking(s)), spots: (s.tracking || defaultTracking(s)).spots.map((x) => (x.id === spot.id ? { ...x, part: k } : x)) } })); }}>{label}</button>)}</div>
        {spot && <Button size="sm" variant="ghost" onClick={() => { L.setShow((s) => ({ ...s, tracking: stopFollowing(s.tracking || defaultTracking(s), movers.map((m) => m.id)) })); L.notify('Stopped following'); }}>Stop following</Button>}
        <p className="muted-note">Or click a person on the stage plan. Draw boxes round groups of people on the Tracking screen to follow a group. Lights only aim — set intensity, colour and zoom as usual.</p>
      </>}
    </section>
  );
}
