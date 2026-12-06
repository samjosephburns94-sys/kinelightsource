'use client';
import FidField from './FidField';
/**
 * The Fixture window: one light's details, every channel with what the cue says and what's actually sent, a test
 * fader, and corrections — flip, limits, nudge — that go to the light and the 3D view. Pan and tilt flips are the
 * light's Invert pan / tilt (so aiming still lands where you point).
 */
import { FlipVertical2, Info, Move, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLumen } from './context';
import { baseValues } from './engine';
import { caps, fixtureRoles } from './roles';
import { correctable, fineOf, hasCorrection } from './chanOut';
import { NumberField, Segmented } from './ui';
import type { ChanOut, Fixture, Programmer, Role } from './types';

export const roleLabel: Partial<Record<Role, string>> = {
  intensity: 'Dimmer', intensityFine: 'Dimmer fine', red: 'Red', green: 'Green', blue: 'Blue', white: 'White', amber: 'Amber', uv: 'UV', lime: 'Lime',
  cyan: 'Cyan', magenta: 'Magenta', yellow: 'Yellow', cto: 'CTO', pan: 'Pan', panFine: 'Pan fine', tilt: 'Tilt', tiltFine: 'Tilt fine', speed: 'Speed',
  strobe: 'Shutter', zoom: 'Zoom', focus: 'Focus', iris: 'Iris', frost: 'Frost', prism: 'Prism', gobo: 'Gobo', goboRotation: 'Gobo turn', colorWheel: 'Colour wheel',
  spin: 'Spin', blade: 'Blade', bladeAngle: 'Blade angle', control: 'Control', fine: 'Fine', generic: '—',
};

export default function FixtureWindow({ id, onClose }: { id: number; onClose: () => void }) {
  const L = useLumen();
  const f = L.show.fixtures.find((x) => x.id === id);
  const [tab, setTab] = useState<'channels' | 'position' | 'details'>('channels');
  const [all, setAll] = useState(false);
  // Live bars: redraw ~8 times a second.
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 120); return () => clearInterval(t); }, []);
  // The test fader puts this light back how it was when the window closes.
  const before = useRef<{ levels?: number[]; vdim?: number } | null>(null);
  const tested = useRef(false);
  useEffect(() => { before.current = { levels: L.prog.levels[id], vdim: L.prog.vdim[id] }; }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => {
    if (tested.current && before.current) {
      const b = before.current;
      L.setProg((p) => { const levels = { ...p.levels }, vdim = { ...p.vdim }; if (b.levels) levels[id] = b.levels; else delete levels[id]; if (b.vdim != null) vdim[id] = b.vdim; else delete vdim[id]; return { ...p, levels, vdim }; });
    }
    onClose();
  };
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); close(); } }; window.addEventListener('keydown', k, true); return () => window.removeEventListener('keydown', k, true); });
  if (!f) return null;

  const same = L.show.fixtures.filter((x) => x.model === f.model && x.manufacturer === f.manufacturer && x.mode === f.mode);
  const targets = all ? same : [f];
  const editFx = (fn: (x: Fixture) => Fixture) => { const ids = new Set(targets.map((x) => x.id)); L.setShow((s) => ({ ...s, fixtures: s.fixtures.map((x) => (ids.has(x.id) ? fn(x) : x)) })); };
  const setOut = (i: number, patch: Partial<ChanOut>) => editFx((x) => {
    const o = { ...(x.out?.[i] || {}), ...patch };
    const out = { ...(x.out || {}) };
    if (hasCorrection(o)) out[i] = o; else delete out[i];
    return { ...x, out: Object.keys(out).length ? out : undefined };
  });
  const roles = fixtureRoles(f), c = caps(f);
  const fines = new Set(roles.map((_, i) => fineOf(f, i)).filter((x) => x >= 0));
  const prog = baseValues(f, L.prog), sent = L.stageEngine.output.get(f.id) || [];
  const test = (i: number, v: number) => { tested.current = true; L.setProg((p: Programmer) => { const levels = { ...p.levels }, vals = [...baseValues(f, p)]; vals[i] = v; levels[f.id] = vals; return { ...p, levels }; }); };
  const nFixed = Object.values(f.out || {}).filter(hasCorrection).length + (f.invertPan ? 1 : 0) + (f.invertTilt ? 1 : 0);

  return createPortal(
    <div className="modal-backdrop looks-backdrop" onClick={close}>
      <div className="modal fixture-window" role="dialog" aria-label={`Fixture ${f.fid} ${f.name}`} onClick={(e) => e.stopPropagation()}>
        <div className="lp-head">
          <strong>{f.fid} · {f.name}</strong>
          <small>{f.manufacturer} {f.model} · {f.mode} · U{f.universe + 1}.{f.address} · {f.channels} ch{nFixed ? ` · ${nFixed} correction${nFixed > 1 ? 's' : ''}` : ''}</small>
          <button className="icon-btn" onClick={close} aria-label="Close"><X size={15} /></button>
        </div>
        <div className="fw-bar">
          <Segmented value={tab} onChange={setTab} options={[['channels', <><SlidersHorizontal size={13} />Channels</>], ...(c.hasPosition ? [['position', <><Move size={13} />Position</>] as ['position', React.ReactNode]] : []), ['details', <><Info size={13} />Details</>]]} />
          {same.length > 1 && <label className="fw-all" title="Changes here go to every light of this model and mode"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />Same for all {same.length} {f.model}</label>}
        </div>

        {tab === 'channels' && <div className="fw-body">
          <p className="muted-note">Flip, limit or nudge a channel and it&rsquo;s corrected on the way out — to the light and in the 3D view. Your cues don&rsquo;t change. The test fader moves just this channel; it goes back when you close.</p>
          <div className="fw-table">
            <div className="fw-row fw-headrow"><span>#</span><span>Channel</span><span>Cue → sent</span><span>Test</span><span>Flip</span><span>Low</span><span>High</span><span>Nudge</span></div>
            {f.channelNames.map((name, i) => {
              const r = roles[i], isFine = fines.has(i);
              const pt = r === 'pan' || r === 'tilt';
              const ok = !isFine && (correctable.has(r) || pt);
              const o = f.out?.[i] || {};
              const flipped = r === 'pan' ? !!f.invertPan : r === 'tilt' ? !!f.invertTilt : !!o.flip;
              return (
                <div key={i} className={'fw-row' + (isFine ? ' fine' : '') + (flipped || hasCorrection(o) ? ' fixed' : '')}>
                  <span className="mono">{i + 1}</span>
                  <span className="fw-name"><b>{name || `Channel ${i + 1}`}</b><small>{roleLabel[r] || r}{f.park?.[i] != null && !isFine && <em className="park-tag" title="Parked on Fixtures in use: this value is always sent, whatever the cues say">Parked at {f.park[i]}</em>}</small></span>
                  <span className="fw-bars" title={`Cue ${prog[i] ?? 0} → sent ${sent[i] ?? 0}`}><i style={{ width: `${((prog[i] ?? 0) / 255) * 100}%` }} /><i className="sent" style={{ width: `${((sent[i] ?? 0) / 255) * 100}%` }} /><small>{prog[i] ?? 0} → {sent[i] ?? 0}</small></span>
                  <input type="range" min={0} max={255} value={prog[i] ?? 0} onChange={(e) => test(i, Number(e.target.value))} aria-label={`Test ${name}`} />
                  {ok ? <label className="fw-flip" title={pt ? `Flip ${r} — the same as Invert ${r}: aiming still lands where you point` : 'Send it upside down (0 ↔ 255)'}><input type="checkbox" checked={flipped} onChange={(e) => (r === 'pan' ? editFx((x) => ({ ...x, invertPan: e.target.checked })) : r === 'tilt' ? editFx((x) => ({ ...x, invertTilt: e.target.checked })) : setOut(i, { flip: e.target.checked }))} /><FlipVertical2 size={13} /></label> : <span className="fw-na" title={isFine ? 'Goes with the channel before it' : 'Flipping a wheel or slot channel would just pick a different slot'}>—</span>}
                  {ok && !pt ? <input type="number" min={0} max={255} placeholder="0" value={o.min ?? ''} onChange={(e) => setOut(i, { min: e.target.value === '' ? undefined : Math.max(0, Math.min(255, Number(e.target.value))) })} aria-label={`Lowest ${name}`} /> : <span />}
                  {ok && !pt ? <input type="number" min={0} max={255} placeholder="255" value={o.max ?? ''} onChange={(e) => setOut(i, { max: e.target.value === '' ? undefined : Math.max(0, Math.min(255, Number(e.target.value))) })} aria-label={`Highest ${name}`} /> : <span />}
                  {ok ? <input type="number" min={-64} max={64} placeholder="0" value={o.nudge ?? ''} onChange={(e) => setOut(i, { nudge: e.target.value === '' ? undefined : Math.max(-64, Math.min(64, Number(e.target.value))) })} aria-label={`Nudge ${name}`} /> : <span />}
                </div>
              );
            })}
          </div>
          {nFixed > 0 && <button className="link-btn" onClick={() => { editFx((x) => ({ ...x, out: undefined, invertPan: false, invertTilt: false })); L.notify('Corrections cleared'); }}>Clear all corrections{all ? ` on all ${same.length}` : ''}</button>}
        </div>}

        {tab === 'position' && c.hasPosition && <div className="fw-body fw-form">
          <div className="toggle-pair">
            <label><input type="checkbox" checked={!!f.invertPan} onChange={(e) => editFx((x) => ({ ...x, invertPan: e.target.checked }))} />Flip pan</label>
            <label><input type="checkbox" checked={!!f.invertTilt} onChange={(e) => editFx((x) => ({ ...x, invertTilt: e.target.checked }))} />Flip tilt</label>
          </div>
          <div className="field-grid two">
            <NumberField label="Pan range" suffix="°" step={10} value={f.panRange || 540} onChange={(v) => editFx((x) => ({ ...x, panRange: v }))} />
            <NumberField label="Tilt range" suffix="°" step={10} value={f.tiltRange || 270} onChange={(v) => editFx((x) => ({ ...x, tiltRange: v }))} />
          </div>
          <label className="field"><span>Mounted</span><Segmented value={f.hang || 'down'} onChange={(v) => editFx((x) => ({ ...x, hang: v }))} options={[['down', 'Hanging'], ['up', 'Floor / standing']]} /></label>
          <div className="rotate-fields" title="Turn the fixture where it's rigged. Y faces it round (about the vertical). X tips it forward or back. Z leans it to one side. Aiming, follow spots and the 3D view all take it into account.">
            <span className="rotate-label">Rotate</span>
            <div className="field-grid three">
              <NumberField label="X · tip" suffix="°" step={5} min={-180} max={180} value={f.rotX || 0} onChange={(v) => editFx((x) => ({ ...x, rotX: v || undefined }))} />
              <NumberField label="Y · facing" suffix="°" step={15} value={f.yaw || 0} onChange={(v) => editFx((x) => ({ ...x, yaw: v }))} />
              <NumberField label="Z · lean" suffix="°" step={5} min={-180} max={180} value={f.rotZ || 0} onChange={(v) => editFx((x) => ({ ...x, rotZ: v || undefined }))} />
            </div>
            {(f.rotX || f.rotZ) ? <button className="link-btn" onClick={() => editFx((x) => ({ ...x, rotX: undefined, rotZ: undefined }))}>Straighten (X and Z back to 0)</button> : null}
          </div>
          <p className="muted-note">Flip pan / tilt when the light moves the other way to the rest. Aiming (pointing at the stage, follow spots, palettes) still lands where you point, and the 3D view turns the same way as the light.</p>
        </div>}

        {tab === 'details' && <div className="fw-body fw-form">
          <label className="field-stack">Name<input value={f.name} onChange={(e) => L.setShow((s) => ({ ...s, fixtures: s.fixtures.map((x) => (x.id === f.id ? { ...x, name: e.target.value } : x)) }))} /></label>
          <div className="field-grid two">
            <FidField id={f.id} label="Fixture number" />
            <NumberField label="Universe" value={f.universe + 1} min={1} onChange={(v) => L.setShow((s) => ({ ...s, fixtures: s.fixtures.map((x) => (x.id === f.id ? { ...x, universe: Math.max(0, Math.round(v) - 1) } : x)) }))} />
            <NumberField label="Address" value={f.address} min={1} max={512} onChange={(v) => L.setShow((s) => ({ ...s, fixtures: s.fixtures.map((x) => (x.id === f.id ? { ...x, address: Math.max(1, Math.min(512, Math.round(v))) } : x)) }))} />
          </div>
          <p className="muted-note">{f.manufacturer} {f.model} · {f.mode} · {f.channels} channels · in {L.show.groups.filter((g) => g.fixtureIds.includes(f.id)).map((g) => g.name).join(', ') || 'no groups'}</p>
        </div>}
      </div>
    </div>,
    document.body,
  );
}
