'use client';
import { ChevronDown, ChevronUp, RotateCcw, RotateCw, Square } from 'lucide-react';
import { useState } from 'react';
import ColorWheel from './ColorWheel';
import { goboImage, goboKey, goboPicFor, pickPicture, readGoboPicture } from './gobos';
import { angleAt, angleOf, dmxForAngle, dmxForSpeed, parseRangeTable, rotationParts, shakesFor, speedAt, type RotationParts } from './ranges';
import { useLumen } from './context';
import { baseValues } from './engine';
import { editFixtures } from './prog';
import { caps, fixtureRoles, hexToRgb } from './roles';
import type { ChanRange, Fixture, Role } from './types';
import { Slider } from './ui';

const mid = (r: ChanRange) => Math.round((r.d[0] + r.d[1]) / 2);

/**
 * One block per wheel-type channel in the selection (colour wheel, gobo wheel 1 & 2, gobo rotation, prism, frost…),
 * with buttons for the fixture's real slots and modes. Mixed fixture types are matched by slot name.
 */
export function WheelChannels({ fixtures, roles, names: only, gobo }: { fixtures: Fixture[]; roles?: Role[]; names?: string[]; gobo?: boolean }) {
  const names: string[] = only ? [...only] : [];
  // A channel the library calls a colour wheel but named e.g. "Movement Macros" doesn't belong in the colour card.
  if (!only) for (const f of fixtures) { const r = fixtureRoles(f); f.channelNames.forEach((n, i) => { if (roles?.includes(r[i]) && !(r[i] === 'colorWheel' && !/col|cto|ctb|filter/i.test(n)) && !names.includes(n)) names.push(n); }); }
  if (!names.length) return null;
  return <>{names.map((n) => <WheelChannel key={n} name={n} gobo={gobo} fixtures={fixtures.filter((f) => f.channelNames.includes(n))} />)}</>;
}

function WheelChannel({ name, fixtures, gobo }: { name: string; fixtures: Fixture[]; gobo?: boolean }) {
  const { prog, setProg, setShow, notify, openMenu, show, bridgeBase } = useLumen();
  const [more, setMore] = useState(false);
  const [table, setTable] = useState<string | null>(null);
  const ref = fixtures.find((f) => f.ranges?.[f.channelNames.indexOf(name)]?.length) || fixtures[0];
  if (!ref) return null;
  const ri = ref.channelNames.indexOf(name);
  const ranges = ref.ranges?.[ri] || [];
  const value = baseValues(ref, prog)[ri] || 0;
  const active = ranges.find((r) => value >= r.d[0] && value <= r.d[1]);

  // Each fixture gets the value from its OWN ranges (mixed models are matched by the label, or by kind).
  const rangesOf = (f: Fixture) => f.ranges?.[f.channelNames.indexOf(name)] || (f.model === ref.model ? ranges : []);
  const apply = (pick: (rs: ChanRange[]) => number | null) => setProg((p) => editFixtures(p, fixtures, (f, v) => {
    const i = f.channelNames.indexOf(name); if (i < 0) return;
    const n = pick(rangesOf(f)); if (n != null) v[i] = n;
  }));
  const setRange = (r: ChanRange) => apply((rs) => { const m = rs.find((x) => x.l === r.l) || (rs === ranges ? r : null); return m ? mid(m) : null; });
  const setRaw = (n: number) => apply(() => n);

  // Rotation: clockwise / anticlockwise / stop / index, with a speed (or angle) — instead of a list of ranges.
  const rot = rotationParts(ranges);
  const rotRanges = rot ? new Set([...rot.cw, ...rot.ccw, ...rot.index, ...(rot.stop ? [rot.stop] : [])]) : new Set<ChanRange>();
  // Shake: the slot that's in (or that's shaking), and its shake ranges.
  const slotOf = (r: ChanRange | undefined) => !r ? undefined : r.t === 'shake' ? ranges.find((x) => (x.t === 'slot' || x.t === 'open') && ((r.n != null && x.n === r.n) || r.l.toLowerCase().startsWith(x.l.toLowerCase() + ' '))) : r.t === 'slot' || r.t === 'open' ? r : undefined;
  const curSlot = slotOf(active);
  const shakes = curSlot ? shakesFor(ranges, curSlot) : [];
  const shaking = active?.t === 'shake';
  const allShakes = ranges.filter((r) => r.t === 'shake');

  // Whole slots first; half-slots and scrolls between slots go behind "more". Repeated labels show once.
  const seen = new Set<string>();
  const primary = ranges.filter((r) => !rotRanges.has(r) && ((r.t === 'slot' && !/\(split\)|→|undefined/.test(r.l)) || r.t === 'open' || r.t === 'closed' || r.t === 'prism' || r.t === 'strobe') && !seen.has(r.l) && !!seen.add(r.l));
  // Channels with nothing but rotation/shake modes show those straight away.
  const rest = ranges.filter((r) => !rotRanges.has(r) && !(allShakes.length && r.t === 'shake' && slotOf(r)));
  const main = primary.length ? primary : rot ? [] : rest;
  const extra = rest.filter((r) => !main.includes(r));
  const isPrism = fixtureRoles(ref)[ri] === 'prism';
  const isGoboSlot = (r: ChanRange) => !!gobo && !r.c && (r.t === 'slot' || r.t === 'open');
  const isPrismSlot = (r: ChanRange) => r.t === 'prism' || (isPrism && r.t !== 'rotate' && r.t !== 'index' && /prism|facet/i.test(r.l));
  const pic = (r: ChanRange) => goboPicFor(show.goboPics, bridgeBase(), ref, name, r.l);
  const icon = (r: ChanRange, k: number) => (r.c ? <i style={{ background: r.c }} /> : isPrismSlot(r) ? <PrismIcon label={r.l} /> : isGoboSlot(r) ? <GoboIcon label={r.l} open={r.t === 'open' || /^open/i.test(r.l)} seed={k} resource={r.g} pic={pic(r)} /> : null);
  const tile = (r: ChanRange) => (isGoboSlot(r) && !/→|\(split\)/.test(r.l)) || isPrismSlot(r);
  // Your own picture for a gobo slot (every light of this model), kept with the show; Update gobos never replaces it.
  const setPic = (r: ChanRange, v: string | null) => setShow((s) => { const m = { ...(s.goboPics || {}) }; const k = goboKey(ref, name, r.l); if (v) m[k] = v; else delete m[k]; return { ...s, goboPics: m }; });
  const uploadPic = async (r: ChanRange) => { const file = await pickPicture(); if (!file) return; try { setPic(r, await readGoboPicture(file)); notify(`${r.l}: picture set on every ${ref.model}`); } catch { notify('That file isn’t a picture'); } };
  const slotActive = (r: ChanRange) => active === r || (shaking && curSlot === r);
  const shakeSpeed = shaking && active ? Math.round(speedAt(active, value) * 100) : 40;
  const plainSlider = !ranges.length || (active && !rotRanges.has(active) && (active.t === 'rotate' || active.t === 'strobe' || (active.t === 'shake' && !curSlot)));
  return (
    <div className={'wheel-block' + (gobo ? ' gobo' : '')}>
      <div className="wheel-head"><span>{name}</span>{active && <em>{shaking && curSlot ? `${curSlot.l} · shaking` : active.l}</em>}</div>
      {main.length > 0 && <div className="wheel-slots">
        {isPrism && !ranges.some((r) => r.d[0] === 0) && <button className={value < (ranges[0]?.d[0] ?? 1) ? 'active' : ''} onClick={() => setRaw(0)}>Off</button>}
        {main.map((r, k) => <button key={k} className={(slotActive(r) ? 'active' : '') + (tile(r) ? ' gobo-tile' : '') + (shaking && curSlot === r ? ' shaking' : '')} onContextMenu={(e) => openMenu(e, `${name} · ${r.l}`, [
          { label: `Set ${r.l}`, run: () => setRange(r) },
          ...(allShakes.length && shakesFor(ranges, r).length ? [{ label: `Shake ${r.l}`, run: () => apply((rs) => dmxForSpeed(shakesFor(rs, rs.find((x) => x.l === r.l) || r), 0.4)) }] : []),
          'sep',
          ...(isGoboSlot(r) && !(r.t === 'open' || /^open/i.test(r.l)) ? [{ label: 'Use my own picture…', run: () => uploadPic(r) }, ...(show.goboPics?.[goboKey(ref, name, r.l)] ? [{ label: 'Remove the picture', run: () => setPic(r, null) }] : [])] : []),
          { label: 'Edit the DMX table…', run: () => setTable(ranges.map((q) => `${q.d[0]}-${q.d[1]} ${q.l}`).join('\n')) },
        ])} onClick={() => setRange(r)} title={`${r.l} · DMX ${r.d[0]}–${r.d[1]}`}>{icon(r, k)}<span>{r.l}</span></button>)}
        {extra.length > 0 && <button className="more" onClick={() => setMore(!more)}>{more ? <ChevronUp size={12} /> : <ChevronDown size={12} />}{more ? 'Less' : `${extra.length} more`}</button>}
      </div>}
      {more && <div className="wheel-slots extra">{extra.map((r, k) => <button key={k} className={active === r ? 'active' : ''} onClick={() => setRange(r)} title={`DMX ${r.d[0]}–${r.d[1]}`}>{icon(r, k + 50)}{r.l}</button>)}</div>}
      {/* Shake the gobo that's in, at a speed. */}
      {shakes.length > 0 && <div className="wheel-shake">
        <button className={shaking ? 'active' : ''} onClick={() => shaking ? setRange(curSlot!) : apply((rs) => dmxForSpeed(shakesFor(rs, rs.find((x) => x.l === curSlot!.l) || curSlot!), shakeSpeed / 100))} title={`Shake ${curSlot!.l}`}>{shaking ? 'Shaking' : 'Shake'}</button>
        {shaking && <Slider label="Speed" value={shakeSpeed} min={1} max={100} step={1} onChange={(n) => apply((rs) => dmxForSpeed(shakesFor(rs, rs.find((x) => x.l === curSlot!.l) || curSlot!), n / 100))} display={`${shakeSpeed}%`} />}
      </div>}
      {rot && <RotationControl parts={rot} active={active} value={value} spin={main.length > 0} apply={apply} />}
      {plainSlider && <Slider label={active ? 'Speed' : 'Value'} value={value} min={active ? active.d[0] : 0} max={active ? active.d[1] : 255} step={1} onChange={setRaw} display={String(value)} />}
      {!ranges.length && table == null && <p className="wheel-hint">No DMX ranges for this channel in the fixture&apos;s profile. <button onClick={() => setTable('')}>Paste its DMX table from the manual</button> to get buttons, shake and rotation controls here.</p>}
      {ranges.length > 0 && table == null && <button className="wheel-table-btn" onClick={() => setTable(ranges.map((r) => `${r.d[0]}-${r.d[1]} ${r.l}`).join('\n'))} title="See or correct this channel's DMX ranges">DMX table</button>}
      {table != null && <div className="wheel-table">
        <textarea value={table} onChange={(e) => setTable(e.target.value)} rows={7} placeholder={'One range per line, from the manual — e.g.\n0-9 Open\n10-19 Gobo 1\n70-79 Gobo 1 shake slow-fast\n128-189 Rotate CW fast-slow\n190-193 Stop\n194-255 Rotate CCW slow-fast'} aria-label={`DMX ranges for ${name}`} />
        <div>
          <button onClick={() => {
            const parsed = parseRangeTable(table);
            if (table.trim() && parsed.length < 2) { notify('Couldn’t read that — one range per line, like “10-19 Gobo 1”'); return; }
            // Every fixture of this model gets them (and they're kept when the library is refreshed).
            setShow((s) => ({ ...s, fixtures: s.fixtures.map((f) => {
              if (f.model !== ref.model || f.manufacturer !== ref.manufacturer) return f;
              const i = f.channelNames.indexOf(name); if (i < 0) return f;
              const next = { ...(f.ranges || {}) }; if (parsed.length) next[i] = parsed; else delete next[i];
              return { ...f, ranges: next };
            }) }));
            notify(parsed.length ? `${name}: ${parsed.length} ranges set on every ${ref.model}` : `${name}: ranges cleared`);
            setTable(null);
          }}>Use these</button>
          <button className="ghost" onClick={() => setTable(null)}>Cancel</button>
        </div>
      </div>}
    </div>
  );
}

/**
 * Rotation from the channel's ranges: ⟲ anticlockwise · stop · clockwise ⟳ (and Index when the channel has fixed
 * angles), with one speed slider (or an angle) — Kinelight picks the exact DMX value in the right range for each fixture.
 */
function RotationControl({ parts, active, value, spin, apply }: { parts: RotationParts; active?: ChanRange; value: number; spin: boolean; apply: (pick: (rs: ChanRange[]) => number | null) => void }) {
  const mode = !active ? null : parts.cw.includes(active) ? 'cw' : parts.ccw.includes(active) ? 'ccw' : parts.stop === active ? 'stop' : parts.index.includes(active) ? 'index' : null;
  const speed = active && (mode === 'cw' || mode === 'ccw') ? Math.max(1, Math.round(speedAt(active, value) * 100)) : 30;
  const angle = active && mode === 'index' ? angleAt(active, value) : 0;
  const maxAngle = Math.max(360, ...parts.index.map((r) => Math.max(...(angleOf(r) || [0, 360]))));
  const go = (m: 'cw' | 'ccw' | 'stop' | 'index', amount = m === 'index' ? angle : speed) => apply((rs) => {
    const p = rotationParts(rs); if (!p) return null;
    if (m === 'stop') return p.stop ? mid(p.stop) : p.index.length ? dmxForAngle(p.index, 0) : null;
    if (m === 'index') return dmxForAngle(p.index, amount);
    return dmxForSpeed(m === 'cw' ? p.cw : p.ccw, amount / 100);
  });
  return (
    <div className="rot-ctl">
      <div className="rot-modes">
        <span>{spin ? 'Spin' : 'Rotation'}</span>
        {parts.ccw.length > 0 && <button className={mode === 'ccw' ? 'active' : ''} onClick={() => go('ccw')} title="Anticlockwise"><RotateCcw size={13} /></button>}
        {(parts.stop || parts.index.length > 0) && <button className={mode === 'stop' || (!mode && !spin) ? 'active' : ''} onClick={() => go('stop')} title="Stop"><Square size={11} /></button>}
        {parts.cw.length > 0 && <button className={mode === 'cw' ? 'active' : ''} onClick={() => go('cw')} title="Clockwise"><RotateCw size={13} /></button>}
        {parts.index.length > 0 && <button className={mode === 'index' ? 'active' : ''} onClick={() => go('index')} title="Turn to a fixed angle">Index</button>}
      </div>
      {(mode === 'cw' || mode === 'ccw') && <Slider label="Speed" value={speed} min={1} max={100} step={1} onChange={(n) => go(mode, n)} display={`${speed}%`} />}
      {mode === 'index' && <Slider label="Angle" value={angle} min={0} max={maxAngle} step={1} onChange={(n) => go('index', n)} display={`${angle}°`} />}
    </div>
  );
}

/**
 * Gobos, rotating gobos and prism, each in its own group. A gobo wheel counts as rotating when the fixture has
 * a rotation channel for it (matched by wheel number, or the only wheel).
 */
export function GoboPrismCard({ fixtures }: { fixtures: Fixture[] }) {
  const wheels: string[] = [], rots: string[] = [], prism: string[] = [];
  for (const f of fixtures) {
    const roles = fixtureRoles(f);
    f.channelNames.forEach((n, i) => {
      const r = roles[i], isPrism = /prism/i.test(n);
      const add = (list: string[]) => { if (!list.includes(n)) list.push(n); };
      if (r === 'prism' || (isPrism && (r === 'goboRotation' || r === 'generic' || r === 'gobo'))) add(prism);
      // "Gobo 1 Shake", "Gobo 2 Index" belong to their wheel rather than being wheels of their own.
      else if ((r === 'gobo' || (r === 'generic' && /anim|effect wheel|fx wheel/i.test(n))) && !/shake|rot|index|spin|speed/i.test(n)) add(wheels);
      else if (r === 'goboRotation' || r === 'gobo') add(rots);
    });
  }
  const num = (s: string) => s.match(/\d+/)?.[0] || null;
  // A rotation channel named after its wheel ("Gobo 1 Rot" → "Gobo 1") belongs to that wheel only.
  const ownerOf = (r: string) => wheels.filter((w) => r.toLowerCase().startsWith(w.toLowerCase() + ' ')).sort((a, b) => b.length - a.length)[0];
  const rotFor = (wheel: string) => rots.filter((r) => { const o = ownerOf(r); if (o) return o === wheel; return wheels.length === 1 ? true : num(r) ? num(r) === (num(wheel) || '1') : wheels.indexOf(wheel) === wheels.length - 1; });
  const used = new Set<string>();
  const groups = wheels.map((w, i) => { const r = rotFor(w); r.forEach((x) => used.add(x)); return { title: wheels.length > 1 ? `Gobo wheel ${num(w) || i + 1}` : 'Gobos', rotating: r.some((x) => !/shake/i.test(x)), names: [w, ...r] }; });
  const loose = rots.filter((r) => !used.has(r));
  return (
    <>
      {groups.map((g) => <div className="gobo-group" key={g.names[0]}>
        <h4>{g.title}<em className={g.rotating ? 'rot' : ''}>{g.rotating ? 'Rotating' : 'Static'}</em></h4>
        <WheelChannels fixtures={fixtures} names={g.names} gobo />
      </div>)}
      {loose.length > 0 && <div className="gobo-group"><h4>Gobo rotation</h4><WheelChannels fixtures={fixtures} names={loose} /></div>}
      {prism.length > 0 && <div className="gobo-group"><h4>Prism</h4><WheelChannels fixtures={fixtures} names={prism} /></div>}
    </>
  );
}

/** Pick any colour and the colour wheel goes to its nearest slot. */
export function WheelColorPicker({ fixtures }: { fixtures: Fixture[] }) {
  const { prog, setProg } = useLumen();
  const wheelOf = (f: Fixture) => { const i = caps(f).colorWheel[0] ?? -1; return { i, slots: (f.ranges?.[i] || []).filter((r) => r.c && r.t !== 'rotate' && !/\(split\)/.test(r.l)) }; };
  const ref = fixtures.find((f) => wheelOf(f).slots.length);
  if (!ref) return null;
  const { i, slots } = wheelOf(ref);
  const v = baseValues(ref, prog)[i] || 0;
  const cur = slots.find((r) => v >= r.d[0] && v <= r.d[1]);
  const rgb = (cur ? hexToRgb(cur.c!) : [1, 1, 1]) as [number, number, number];
  const pick = (want: [number, number, number]) => setProg((p) => editFixtures(p, fixtures, (f, vals) => {
    const w = wheelOf(f); if (w.i < 0 || !w.slots.length) return;
    const norm = (c: number[]) => { const m = Math.max(...c, 1e-6); return c.map((x) => x / m); };
    const a = norm(want);
    let best = w.slots[0], bestD = Infinity;
    for (const s of w.slots) { const b = norm(hexToRgb(s.c!)); const d = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2; if (d < bestD) { bestD = d; best = s; } }
    vals[w.i] = mid(best);
  }));
  return (
    <div className="wheel-picker">
      <ColorWheel rgb={rgb} onChange={pick} size={96} />
      <p>Pick any colour — the wheel goes to its nearest slot{cur ? <>: <b>{cur.l}</b></> : ''}.</p>
    </div>
  );
}

export function hasWheels(fixtures: Fixture[], key: 'colorWheel' | 'gobo' | 'prism') {
  return fixtures.some((f) => {
    const c = caps(f);
    return key === 'gobo' ? c.gobo.length || c.goboRotation.length : key === 'prism' ? c.prism.length || c.frost.length : c.colorWheel.length;
  });
}

/**
 * A gobo as it looks on the wheel: a round steel plate. Uses the fixture library's picture when there is one
 * (or a library gobo with the same name); otherwise a drawn pattern, different for each slot number.
 */
export function GoboIcon({ label, open, seed, resource, size = 30, pic }: { label: string; open?: boolean; seed: number; resource?: string; size?: number; pic?: string }) {
  const img = open ? null : pic || goboImage(label, resource);
  // eslint-disable-next-line @next/next/no-img-element
  if (img) return <span className="gobo-pic" style={{ width: size, height: size }}><img src={img} alt="" draggable={false} /></span>;
  const t = label.toLowerCase();
  const n = Number(t.match(/\d+/)?.[0] || seed + 1);
  const ring = (r: number, k: number) => Array.from({ length: k }, (_, a) => <circle key={a} cx={Math.cos((a / k) * Math.PI * 2) * r} cy={Math.sin((a / k) * Math.PI * 2) * r} r={0.9} />);
  let shape: React.ReactNode;
  if (open) shape = <circle r={6.6} />;
  else if (/star/.test(t)) shape = <polygon points={star(5, 6.2, 2.6)} />;
  else if (/dot|bubble|point/.test(t)) shape = <>{ring(4.6, 8)}<circle r={1.3} /></>;
  else if (/ring|circle|donut|halo|tunnel/.test(t)) shape = <><circle r={5.6} fill="none" strokeWidth={1.4} stroke="currentColor" /><circle r={2.6} fill="none" strokeWidth={1.4} stroke="currentColor" /></>;
  else if (/line|bar|stripe|grid|slat/.test(t)) shape = <>{[-4.2, -1.4, 1.4, 4.2].map((x) => <rect key={x} x={x - 0.6} y={-7} width={1.2} height={14} />)}</>;
  else if (/triangle|tri\b/.test(t)) shape = <polygon points="0,-6 5.4,3.6 -5.4,3.6" />;
  else if (/flower|petal|rose/.test(t)) shape = <>{[0, 45, 90, 135].map((a) => <ellipse key={a} rx={1.3} ry={6} transform={`rotate(${a})`} />)}</>;
  else if (/cross|plus/.test(t)) shape = <><rect x={-0.9} y={-6.5} width={1.8} height={13} /><rect x={-6.5} y={-0.9} width={13} height={1.8} /></>;
  else if (/spiral|swirl|vortex|twirl/.test(t)) shape = <>{[0, 120, 240].map((a) => <path key={a} d="M0 0 C 2 -1 4 1 5.5 4.5" fill="none" strokeWidth={1.3} stroke="currentColor" transform={`rotate(${a})`} />)}</>;
  else {
    // Plain "Gobo 4": a classic pattern picked by its number, so each slot on the wheel looks different.
    const designs: React.ReactNode[] = [
      <g key="d0">{ring(4.8, 10)}</g>,
      <polygon key="d1" points={star(6, 6.2, 2.4)} />,
      <g key="d2">{Array.from({ length: 8 }, (_, a) => <rect key={a} x={-0.55} y={-6.6} width={1.1} height={4.2} transform={`rotate(${a * 45})`} />)}<circle r={1.4} /></g>,
      <g key="d3"><circle r={5.8} fill="none" strokeWidth={1.1} stroke="currentColor" /><circle r={3.4} fill="none" strokeWidth={1.1} stroke="currentColor" /><circle r={1} /></g>,
      <g key="d4">{[0, 60, 120].map((a) => <ellipse key={a} rx={1.2} ry={6} transform={`rotate(${a})`} />)}</g>,
      <g key="d5">{[-3.5, 0, 3.5].map((x) => [-3.5, 0, 3.5].map((y) => <rect key={`${x}${y}`} x={x - 1} y={y - 1} width={2} height={2} transform="rotate(45)" />))}</g>,
      <g key="d6">{Array.from({ length: 7 }, (_, k) => { const a = (n * 2.39996 + k * 1.7) % (Math.PI * 2), r = 1 + ((n * 7 + k * 3) % 5); return <circle key={k} cx={Math.cos(a) * r} cy={Math.sin(a) * r} r={0.8 + ((n + k) % 3) * 0.5} />; })}</g>,
      <g key="d7">{[0, 90, 180, 270].map((a) => <path key={a} d="M0 -1.2 L1.6 -6.4 L-1.6 -6.4 Z" transform={`rotate(${a + 45})`} />)}<circle r={1.6} /></g>,
    ];
    shape = designs[(n - 1 + designs.length * 4) % designs.length];
  }
  return (
    <svg className="gobo-icon" viewBox="-8 -8 16 16" width={size} height={size} aria-hidden="true">
      <circle r={7.6} className="gobo-plate" />
      <g className="gobo-light">{shape}</g>
    </svg>
  );
}

/**
 * A prism's picture: the beam split into its facets — 3, 4, 5, 6, 8… spots in a ring (a ring of spots and one in the
 * middle when it has a centre facet), or side by side for a linear prism.
 */
export function PrismIcon({ label, size = 30 }: { label: string; size?: number }) {
  const t = label.toLowerCase();
  const n = Math.max(2, Math.min(24, Number(t.match(/(\d+)\s*-?\s*(?:facet|fold|x|way|beam|face)/)?.[1] || t.match(/\d+/)?.[0] || 3)));
  const linear = /linear|line|bar|flat/.test(t), centre = /cent|middle|\+\s*1/.test(t), anim = /anim|rotat|spin/.test(t);
  const spot = n > 8 ? 1.1 : n > 5 ? 1.5 : 2.1;
  const dots = linear
    ? Array.from({ length: n }, (_, k) => [((k - (n - 1) / 2) * 11) / Math.max(n - 1, 1), 0])
    : Array.from({ length: n }, (_, k) => { const a = (k / n) * Math.PI * 2 - Math.PI / 2, r = n > 8 ? 5.2 : 4.2; return [Math.cos(a) * r, Math.sin(a) * r]; });
  if (centre && !linear) dots.push([0, 0]);
  return (
    <svg className="gobo-icon prism-icon" viewBox="-8 -8 16 16" width={size} height={size} aria-hidden="true">
      <circle r={7.6} className="gobo-plate" />
      {!linear && !anim && <polygon className="prism-face" points={Array.from({ length: Math.min(n, 12) }, (_, k) => { const a = (k / Math.min(n, 12)) * Math.PI * 2 - Math.PI / 2; return `${(Math.cos(a) * 2.2).toFixed(2)},${(Math.sin(a) * 2.2).toFixed(2)}`; }).join(' ')} />}
      <g className="gobo-light">{dots.map(([x, y], k) => <circle key={k} cx={x} cy={y} r={spot} opacity={0.85} />)}</g>
    </svg>
  );
}

function star(n: number, R: number, r: number) {
  return Array.from({ length: n * 2 }, (_, k) => { const a = (k * Math.PI) / n - Math.PI / 2, rad = k % 2 ? r : R; return `${(Math.cos(a) * rad).toFixed(2)},${(Math.sin(a) * rad).toFixed(2)}`; }).join(' ');
}
