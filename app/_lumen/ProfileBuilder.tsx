'use client';
import { ArrowDown, ArrowUp, ClipboardPaste, Plus, Save, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useLumen } from './context';
import { detectRole, homeValuesFor, kindLabels, profileTemplates, roleLabels, roleOrder, rolesFor } from './roles';
import type { FixtureKind, Profile, Role } from './types';
import { Button, Modal } from './ui';

type Row = { name: string; role: Role; home: number };
type ModeDraft = { name: string; rows: Row[] };
const kindCategory: Record<FixtureKind, string> = { mover: 'Moving Head', wash: 'Wash', par: 'Color Changer', bar: 'Pixel Bar', strobe: 'Strobe', dimmer: 'Dimmer', sfx: 'Pyro', other: 'Other' };

function rowsFrom(names: string[], roles?: Record<string, Role>, homes?: number[]): Row[] {
  const r = rolesFor(names, roles);
  const h = homeValuesFor(r, homes);
  return names.map((name, i) => ({ name, role: r[i], home: h[i] }));
}

export default function ProfileBuilder({ initial, onClose }: { initial: Profile | null; onClose: () => void }) {
  const L = useLumen();
  const [name, setName] = useState(initial?.name || '');
  const [maker, setMaker] = useState(initial?.manufacturer || '');
  const [kind, setKind] = useState<FixtureKind>(() => {
    const c = (initial?.categories || []).join(' ').toLowerCase();
    return c.includes('moving') ? 'mover' : c.includes('strobe') ? 'strobe' : c.includes('bar') || c.includes('pixel') ? 'bar' : c.includes('dimmer') ? 'dimmer' : 'par';
  });
  const [modes, setModes] = useState<ModeDraft[]>(() => initial?.modes.length ? initial.modes.map((m) => ({ name: m.name, rows: rowsFrom(m.channelNames || Array.from({ length: m.channels }, (_, i) => initial.channels[i] || `Channel ${i + 1}`), initial.roles, m.homeValues) })) : [{ name: 'Standard', rows: [] }]);
  const [modeIndex, setModeIndex] = useState(0);
  const [paste, setPaste] = useState('');
  const [beam, setBeam] = useState<[number, number]>(initial?.physical?.beam || [20, 20]);
  const mode = modes[modeIndex];
  const setRows = (fn: (rows: Row[]) => Row[]) => setModes((ms) => ms.map((m, i) => (i === modeIndex ? { ...m, rows: fn(m.rows) } : m)));

  const applyNames = (names: string[]) => {
    const clean = names.map((n) => n.trim()).filter(Boolean);
    setRows(() => rowsFrom(clean));
    if (!mode.name || /^\d+ ?ch/.test(mode.name) || mode.name === 'Standard') setModes((ms) => ms.map((m, i) => (i === modeIndex ? { ...m, name: `${clean.length}ch` } : m)));
  };

  const save = () => {
    if (!name.trim()) { L.notify('Give the profile a name'); return; }
    if (modes.some((m) => !m.rows.length)) { L.notify('Every mode needs at least one channel'); return; }
    const roles: Record<string, Role> = {};
    const uniqueModes = modes.map((m) => {
      const seen = new Map<string, number>();
      const names = m.rows.map((r) => { const base = r.name.trim() || roleLabels[r.role]; const n = (seen.get(base) || 0) + 1; seen.set(base, n); return n > 1 ? `${base} ${n}` : base; });
      names.forEach((n, i) => (roles[n] = m.rows[i].role));
      return { name: m.name || `${m.rows.length}ch`, shortName: m.name || `${m.rows.length}ch`, channels: names.length, channelNames: names, homeValues: m.rows.map((r) => Math.max(0, Math.min(255, r.home))) };
    });
    const profile: Profile = {
      manufacturer: maker.trim() || 'Custom', manufacturerKey: 'custom', fixtureKey: initial?.fixtureKey && initial.source === 'Custom' ? initial.fixtureKey : `custom-${Date.now()}`,
      name: name.trim(), shortName: name.trim(), categories: [kindCategory[kind]], modes: uniqueModes, channels: Array.from(new Set(uniqueModes.flatMap((m) => m.channelNames))), roles, source: 'Custom',
      physical: { panMax: initial?.physical?.panMax || 540, tiltMax: initial?.physical?.tiltMax || 270, beam },
    };
    L.setShow((s) => {
      const exists = s.customProfiles.some((p) => p.fixtureKey === profile.fixtureKey);
      return { ...s, customProfiles: exists ? s.customProfiles.map((p) => (p.fixtureKey === profile.fixtureKey ? profile : p)) : [...s.customProfiles, profile] };
    });
    L.notify(`${profile.name} saved to your profiles`);
    onClose();
    L.openPatch(profile);
  };

  return (
    <Modal title={initial?.source === 'Custom' && initial.name ? `Edit ${initial.name}` : 'Create a fixture profile'} eyebrow="PROFILE BUILDER" onClose={onClose} wide className="builder">
      <div className="builder-body">
        <div className="builder-meta">
          <label>Fixture name<input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. SlimPAR Pro QZ12" /></label>
          <label>Manufacturer<input value={maker} onChange={(e) => setMaker(e.target.value)} placeholder="e.g. Chauvet" /></label>
          <label>Type<select value={kind} onChange={(e) => setKind(e.target.value as FixtureKind)}>{Object.entries(kindLabels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>Beam angle<span className="pair"><input type="number" value={beam[0]} onChange={(e) => setBeam([Number(e.target.value), beam[1]])} />–<input type="number" value={beam[1]} onChange={(e) => setBeam([beam[0], Number(e.target.value)])} />°</span></label>
        </div>

        <div className="builder-templates"><span>Start from</span>{profileTemplates.map((t) => <button key={t.name} onClick={() => { applyNames(t.channels); setKind(t.kind); }}>{t.name}</button>)}</div>

        <div className="mode-tabs">
          {modes.map((m, i) => <button key={i} className={i === modeIndex ? 'active' : ''} onClick={() => setModeIndex(i)}>{m.name || `Mode ${i + 1}`}<small>{m.rows.length}ch</small></button>)}
          <button className="add" onClick={() => { setModes((ms) => [...ms, { name: `Mode ${ms.length + 1}`, rows: [...mode.rows] }]); setModeIndex(modes.length); }}><Plus size={13} />Mode</button>
        </div>

        <div className="builder-grid">
          <div className="builder-channels">
            <div className="mode-name-row">
              <label>Mode name<input value={mode.name} onChange={(e) => setModes((ms) => ms.map((m, i) => (i === modeIndex ? { ...m, name: e.target.value } : m)))} /></label>
              {modes.length > 1 && <Button size="sm" variant="ghost" onClick={() => { setModes((ms) => ms.filter((_, i) => i !== modeIndex)); setModeIndex(0); }}><Trash2 size={13} />Remove mode</Button>}
            </div>
            <div className="channel-rows">
              <div className="channel-row head"><span>#</span><span>Channel name</span><span>Does</span><span>Home</span><span /></div>
              {mode.rows.map((r, i) => (
                <div className={'channel-row role-' + r.role} key={i}>
                  <b>{i + 1}</b>
                  <input value={r.name} onChange={(e) => { const v = e.target.value; setRows((rows) => rows.map((x, k) => (k === i ? { ...x, name: v, role: x.role === detectRole(x.name) ? detectRole(v) : x.role } : x))); }} />
                  <select value={r.role} onChange={(e) => setRows((rows) => rows.map((x, k) => (k === i ? { ...x, role: e.target.value as Role, home: e.target.value === 'pan' || e.target.value === 'tilt' ? 128 : x.home } : x)))}>{roleOrder.map((k) => <option key={k} value={k}>{roleLabels[k]}</option>)}</select>
                  <input type="number" min={0} max={255} value={r.home} onChange={(e) => setRows((rows) => rows.map((x, k) => (k === i ? { ...x, home: Number(e.target.value) } : x)))} />
                  <span className="row-tools">
                    <button disabled={i === 0} onClick={() => setRows((rows) => { const n = [...rows]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; return n; })} aria-label="Move up"><ArrowUp size={12} /></button>
                    <button disabled={i === mode.rows.length - 1} onClick={() => setRows((rows) => { const n = [...rows]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; return n; })} aria-label="Move down"><ArrowDown size={12} /></button>
                    <button onClick={() => setRows((rows) => rows.filter((_, k) => k !== i))} aria-label="Remove"><Trash2 size={12} /></button>
                  </span>
                </div>
              ))}
              <button className="add-channel" onClick={() => setRows((rows) => [...rows, { name: `Channel ${rows.length + 1}`, role: 'generic', home: 0 }])}><Plus size={13} />Add channel</button>
            </div>
          </div>
          <div className="builder-paste">
            <h3><ClipboardPaste size={14} />Type or paste the channel list</h3>
            <p>One per line or separated by commas, in DMX order — straight from the manual. Kinelight guesses what each one does; fix any guesses on the left.</p>
            <textarea value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={'Dimmer\nRed\nGreen\nBlue\nWhite\nStrobe'} rows={9} />
            <Button variant="outline" disabled={!paste.trim()} onClick={() => { applyNames(paste.split(/[\n,;\t]+/)); setPaste(''); }}>Use this list</Button>
          </div>
        </div>
      </div>
      <footer className="dialog-actions">
        <span>{modes.length} mode{modes.length > 1 ? 's' : ''} · {mode.rows.length} channels in “{mode.name}”</span>
        <Button onClick={save}><Save size={15} />Save & patch</Button>
      </footer>
    </Modal>
  );
}
