'use client';
import { FileUp, FolderOpen, Plus, Save, Warehouse } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLumen } from './context';
import { diskFolder, listVenues, OldBridge, readVenue, saveVenue, venueKeys, type VenueData, type VenueInfo } from './diskStore';
import { emptyShow, normaliseShow } from './store';
import type { NetworkForm, ShowState } from './types';
import { Button, Modal } from './ui';

/** Venues saved in this browser before the show folder existed (still offered, and moved to the folder when saved). */
type OldVenue = { id: number; name: string; savedAt: string; withRig: boolean; data: Partial<ShowState> };
const OLD_KEY = 'lumen-venues';
const oldVenues = (): OldVenue[] => { try { return JSON.parse(localStorage.getItem(OLD_KEY) || '[]'); } catch { return []; } };

/**
 * The venue: the stage, bars, curtains and video wall, the lights and their patch, universes, house lights and the
 * output set-up — saved in the show folder as Venues/<name>/, so any show can load it.
 */
export default function Venues() {
  const L = useLumen();
  const current = L.show.venue?.name || null;
  const [dialog, setDialog] = useState<'load' | 'new' | null>(null);
  const [importing, setImporting] = useState<Importable | null>(null);
  const [saving, setSaving] = useState(false);

  const saveCurrent = async () => {
    if (!current) { setDialog('new'); return; }
    setSaving(true);
    try { const r = await saveVenue(L.show, current, L.networkForm); L.notify(`${current} saved — ${r.rel}`); }
    catch (e) { L.notify(e instanceof Error ? e.message : 'Could not save the venue'); }
    finally { setSaving(false); }
  };

  return (
    <section className="venue-card">
      <div className="venue-card-head">
        <span className="venue-icon"><Warehouse size={16} /></span>
        <div><small>Venue</small><b>{current || 'No venue yet'}</b></div>
      </div>
      <div className="venue-card-btns">
        <button onClick={() => setDialog('load')}><FolderOpen size={15} />Load venue</button>
        <button onClick={() => setDialog('new')}><Plus size={15} />New venue</button>
      </div>
      {current && <button className="venue-save" onClick={saveCurrent} disabled={saving}><Save size={13} />{saving ? 'Saving…' : `Save changes to ${current}`}</button>}
      <p className="venue-note">{current ? `Saved with the show, and in the show folder under Venues / ${current}.` : 'Stage, bars, lights, patch and output — saved in the show folder under Venues.'}</p>
      {dialog === 'load' && <LoadVenue onClose={() => setDialog(null)} onFile={(f) => { setDialog(null); setImporting(f); }} />}
      {importing && <ImportScreen file={importing} onClose={() => setImporting(null)} />}
      {dialog === 'new' && <NewVenue onClose={() => setDialog(null)} />}
    </section>
  );
}

function LoadVenue({ onClose, onFile }: { onClose: () => void; onFile: (f: Importable) => void }) {
  const L = useLumen();
  const [list, setList] = useState<VenueInfo[] | null>(null);
  const [problem, setProblem] = useState('');
  const old = oldVenues();
  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        const f = await diskFolder();
        if (!f.path || !f.exists) { setProblem('Choose a show folder on the Disk tab to keep venues there.'); setList([]); return; }
        setList(await listVenues());
      } catch (e) { setProblem(e instanceof OldBridge ? e.message : 'The Kinelight bridge isn’t running — restart Kinelight'); setList([]); }
    }, 0);
    return () => clearTimeout(t);
  }, []);
  // A venue from the folder goes through the same import screen, so you choose what to bring in.
  const load = async (v: VenueInfo) => { try { const f = await readVenue(v.folder); onFile({ fileName: `${v.name}.kinelight-venue`, name: f.name || v.name, data: f.data, network: f.network, isVenue: true }); } catch (e) { L.notify(e instanceof Error ? e.message : 'Could not open that venue'); } };
  return (
    <Modal title="Load venue" eyebrow="VENUES" onClose={onClose}>
      <div className="venue-dialog">
        <button className="venue-open-file" onClick={() => pickImportable().then((f) => { if (f) onFile(f); }).catch((e) => L.notify(e instanceof Error ? e.message : 'That isn’t a Kinelight file'))}>
          <FileUp size={20} /><span><b>Open a .kinelight file…</b><small>Any show or venue file — then choose what to bring in: the stage, trusses, lights and patch, groups, house lights, output…</small></span>
        </button>
        {problem && <p className="warn-text">{problem}</p>}
        {list === null ? <p className="muted-note">Looking in the show folder…</p>
          : list.length ? <div className="venue-list">{list.map((v) => <div key={v.folder} className={'venue-item' + (L.show.venue?.name === v.name ? ' current' : '')}>
            <Warehouse size={18} />
            <span><b>{v.name}</b><small>{v.fixtures} lights · {v.universes} universe{v.universes === 1 ? '' : 's'} · {v.trusses} bars{v.stage ? ` · ${v.stage.width} × ${v.stage.depth} m` : ''} · saved {new Date(v.savedAt).toLocaleDateString()}</small></span>
            <Button size="sm" onClick={() => load(v)}>Load</Button>
          </div>)}</div>
          : !problem && <p className="muted-note">No venues in the show folder yet — make one with New venue.</p>}
        {old.length > 0 && <>
          <h3>Saved in this browser only</h3>
          <div className="venue-list">{old.map((v) => <div key={v.id} className="venue-item old">
            <Warehouse size={18} />
            <span><b>{v.name}</b><small>{v.withRig ? `${v.data.fixtures?.length || 0} lights` : 'Stage only'} · {new Date(v.savedAt).toLocaleDateString()} — save it to move it into the show folder</small></span>
            <Button size="sm" variant="outline" onClick={() => onFile({ fileName: v.name, name: v.name, data: v.data, isVenue: true })}>Load</Button>
          </div>)}</div>
        </>}
      </div>
    </Modal>
  );
}

function NewVenue({ onClose }: { onClose: () => void }) {
  const L = useLumen();
  const [name, setName] = useState('');
  const [start, setStart] = useState<'current' | 'blank'>(L.show.fixtures.length ? 'current' : 'blank');
  const [busy, setBusy] = useState(false);
  const create = async () => {
    const n = name.trim(); if (!n) { L.notify('Give the venue a name'); return; }
    let next = L.show;
    if (start === 'blank') {
      if (L.show.fixtures.length && !window.confirm(`Start ${n} empty? The stage, bars and lights in this show are cleared (cues and looks stay). Undo with ⌘Z.`)) return;
      const e = emptyShow(); const blank: Record<string, unknown> = {};
      for (const k of venueKeys) blank[k] = (e as Record<string, unknown>)[k];
      next = { ...L.show, ...(blank as VenueData), house: undefined, tracking: undefined };
    }
    next = { ...next, venue: { name: n } };
    L.setShow(() => next);
    setBusy(true);
    try { const r = await saveVenue(next, n, L.networkForm); L.notify(`${n} created — ${r.rel}`); onClose(); }
    catch (e) { L.notify(`${n} is set for this show, but not saved to the show folder: ${e instanceof Error ? e.message : 'no show folder'}`); onClose(); }
    finally { setBusy(false); }
  };
  return (
    <Modal title="New venue" eyebrow="VENUES" onClose={onClose}>
      <div className="venue-dialog">
        <label className="venue-name">Venue name<input autoFocus value={name} placeholder="e.g. Main hall" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void create(); }} /></label>
        <div className="venue-start">
          <button className={start === 'current' ? 'on' : ''} onClick={() => setStart('current')} disabled={!L.show.fixtures.length}><b>From what’s on stage now</b><small>{L.show.fixtures.length} lights, {L.show.trusses.length} bars, {L.show.universes.length} universes, {L.show.stage.width} × {L.show.stage.depth} m stage</small></button>
          <button className={start === 'blank' ? 'on' : ''} onClick={() => setStart('blank')}><b>Empty</b><small>A fresh stage with no lights — build the rig for this venue</small></button>
        </div>
        <p className="muted-note">Saved in the show folder as <b>Venues / {name.trim() || 'name'}</b>, with the lights, patch, bars, stage and output set-up. Every Save on the Disk tab keeps it up to date.</p>
        <div className="button-row"><Button onClick={create} disabled={busy || !name.trim()}><Plus size={14} />Create venue</Button><Button variant="ghost" onClick={onClose}>Cancel</Button></div>
      </div>
    </Modal>
  );
}

/* ---------- importing from any .kinelight file ---------- */
type Importable = { fileName: string; name: string; data: Partial<ShowState>; network?: unknown; isVenue: boolean };

/** Ask for a .kinelight show file or a .kinelight-venue file and read it. */
function pickImportable(): Promise<Importable | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = '.kinelight,.kinelight-venue,.json,.lumen';
    input.onchange = async () => {
      const f = input.files?.[0]; if (!f) { resolve(null); return; }
      try {
        const raw = JSON.parse(await f.text());
        const base = f.name.replace(/\.(kinelight-venue|kinelight|lumen\.json|json|lumen)$/i, '');
        if (raw.kinelightVenue) { resolve({ fileName: f.name, name: raw.name || base, data: raw.data || {}, network: raw.network, isVenue: true }); return; }
        const show = normaliseShow(raw.show || raw);
        if (!Array.isArray(show.fixtures)) throw new Error('not a show');
        resolve({ fileName: f.name, name: show.venue?.name || base, data: show, network: raw.venue?.network, isVenue: false });
      } catch { reject(new Error(`${f.name} isn’t a Kinelight show or venue file`)); }
    };
    input.click();
  });
}

type PartKey = 'stage' | 'trusses' | 'curtains' | 'videoWall' | 'patch' | 'groups' | 'house' | 'tracking' | 'output' | 'looks' | 'palettes' | 'shows';
type Part = { key: PartKey; label: string; detail: string; has: boolean; venue: boolean; needs?: PartKey; note?: string };

/**
 * What to bring in from a file: tick the parts you want. Venue parts (stage, trusses, lights and patch…) are ticked by
 * default; show parts (looks, presets, cues and shows) are there too, unticked.
 */
function ImportScreen({ file, onClose }: { file: Importable; onClose: () => void }) {
  const L = useLumen();
  const d = file.data, cur = L.show;
  const n = (a: unknown[] | undefined) => (a || []).length;
  const pieces = (d.productions || []).reduce((k, p) => k + p.acts.reduce((m, a) => m + a.tracks.length, 0), 0);
  const parts: Part[] = [
    { key: 'stage', label: 'Stage', detail: d.stage ? `${d.stage.width} × ${d.stage.depth} m, ${d.stage.height} m high${d.stage.outdoor ? ', outdoor' : ''}` : '—', has: !!d.stage, venue: true },
    { key: 'trusses', label: 'Trusses', detail: `${n(d.trusses)} truss${n(d.trusses) === 1 ? '' : 'es'}`, has: n(d.trusses) > 0, venue: true },
    { key: 'curtains', label: 'Curtains', detail: `${n(d.curtains)}`, has: n(d.curtains) > 0, venue: true },
    { key: 'videoWall', label: 'Video wall', detail: d.videoWall ? `${d.videoWall.width} × ${d.videoWall.height} m` : '—', has: !!d.videoWall, venue: true },
    { key: 'patch', label: 'Lights & patch', detail: `${n(d.fixtures)} lights in ${n(d.universes)} universe${n(d.universes) === 1 ? '' : 's'}${n(d.customProfiles) ? `, ${n(d.customProfiles)} own profiles` : ''}`, has: n(d.fixtures) > 0, venue: true, note: 'Replaces the lights and universes in this show' },
    { key: 'groups', label: 'Groups', detail: `${n(d.groups)} group${n(d.groups) === 1 ? '' : 's'}`, has: n(d.groups) > 0, venue: true, needs: 'patch' },
    { key: 'house', label: 'House lights', detail: d.house ? `${n(d.house.channels)} channels, ${n(d.house.zones)} zones, ${n(d.house.presets)} presets` : '—', has: !!d.house && n(d.house.channels) > 0, venue: true },
    { key: 'tracking', label: 'Camera tracking set-up', detail: d.tracking ? 'Calibration, masks and follow spots' : '—', has: !!d.tracking, venue: true },
    { key: 'output', label: 'Output set-up', detail: file.network ? 'Nodes, Art-Net / sACN' : 'Not in this file', has: !!file.network, venue: true, note: 'Changes where this Mac sends DMX' },
    { key: 'looks', label: 'Looks', detail: `${n(d.looks)} look${n(d.looks) === 1 ? '' : 's'}`, has: n(d.looks) > 0, venue: false, needs: 'patch' },
    { key: 'palettes', label: 'Colour, position & beam presets', detail: `${n(d.palettes)}`, has: n(d.palettes) > 0, venue: false, needs: 'patch' },
    { key: 'shows', label: 'Shows, cues & timelines', detail: `${n(d.productions)} show${n(d.productions) === 1 ? '' : 's'}, ${pieces} piece${pieces === 1 ? '' : 's'}, ${n(d.cues)} cues`, has: n(d.productions) > 0 || n(d.cues) > 0, venue: false, needs: 'patch', note: 'Replaces the shows and cues in this show' },
  ];
  const [on, setOn] = useState<Record<PartKey, boolean>>(() => Object.fromEntries(parts.map((p) => [p.key, p.has && p.venue && p.key !== 'output'])) as Record<PartKey, boolean>);
  const [keep, setKeep] = useState(true);
  const [venueName, setVenueName] = useState(file.name);
  const [busy, setBusy] = useState(false);
  const toggle = (k: PartKey) => setOn((o) => ({ ...o, [k]: !o[k] }));
  /** Parts that point at lights by number only make sense with the same lights. */
  const warn = (p: Part) => p.needs && on[p.key] && !on[p.needs] && n(d.fixtures) > 0 ? 'Points at the lights in this file — bring in Lights & patch too, or they may not match' : null;
  const anyVenue = parts.some((p) => p.venue && p.key !== 'output' && on[p.key]);

  const apply = async () => {
    const chosen = parts.filter((p) => on[p.key] && p.has);
    if (!chosen.length) { L.notify('Tick at least one thing to bring in'); return; }
    const next: Partial<ShowState> = {};
    if (on.stage && d.stage) next.stage = d.stage;
    if (on.trusses) next.trusses = d.trusses;
    if (on.curtains) next.curtains = d.curtains;
    if (on.videoWall) next.videoWall = d.videoWall;
    if (on.patch) { next.fixtures = d.fixtures; next.universes = d.universes; next.customProfiles = [...cur.customProfiles, ...(d.customProfiles || []).filter((p) => !cur.customProfiles.some((c) => c.manufacturer === p.manufacturer && c.name === p.name))]; }
    if (on.groups) next.groups = d.groups;
    else if (on.patch) next.groups = cur.groups.map((g) => ({ ...g, fixtureIds: g.fixtureIds.filter((id) => d.fixtures?.some((f) => f.id === id)) }));
    if (on.house) next.house = d.house;
    if (on.tracking) next.tracking = d.tracking;
    if (on.looks) next.looks = d.looks;
    if (on.palettes) next.palettes = d.palettes;
    if (on.shows) { next.productions = d.productions; next.activeProduction = d.activeProduction; next.cues = d.cues; }
    const name = venueName.trim();
    const result: ShowState = { ...cur, ...next, ...(anyVenue && name ? { venue: { name } } : {}) };
    L.setShow(() => result);
    if (on.output && file.network) { const nf = { ...L.networkForm, ...(file.network as NetworkForm) }; L.setNetworkForm(nf); void fetch(`${L.bridgeBase()}/settings`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(nf) }).catch(() => {}); }
    let saved = '';
    if (keep && anyVenue && name) {
      setBusy(true);
      try { const r = await saveVenue(result, name, on.output ? file.network : L.networkForm); saved = ` — saved as ${r.rel.split('/').slice(0, 2).join(' / ')}`; }
      catch (e) { saved = ` — not saved to the show folder (${e instanceof Error ? e.message : 'no show folder'})`; }
      setBusy(false);
    }
    L.notify(`Brought in ${chosen.map((p) => p.label.toLowerCase()).join(', ')} from ${file.fileName}${saved}`);
    onClose();
  };

  return (
    <Modal title="What do you want to bring in?" eyebrow={file.isVenue ? 'LOAD VENUE' : 'IMPORT FROM A SHOW FILE'} onClose={onClose} wide>
      <div className="venue-dialog">
        <p className="muted-note">From <b>{file.fileName}</b>. Ticked parts replace the same parts of this show; everything else stays as it is. ⌘Z undoes it.</p>
        <div className="import-groups">
          {([['Venue', true], ['Show', false]] as [string, boolean][]).map(([title, venue]) => (
            <div key={title} className="import-group">
              <div className="import-group-head"><h3>{title}</h3>
                <button className="link-btn" onClick={() => setOn((o) => { const x = { ...o }; parts.filter((p) => p.venue === venue && p.has).forEach((p) => (x[p.key] = true)); return x; })}>All</button>
                <button className="link-btn" onClick={() => setOn((o) => { const x = { ...o }; parts.filter((p) => p.venue === venue).forEach((p) => (x[p.key] = false)); return x; })}>None</button></div>
              {parts.filter((p) => p.venue === venue).map((p) => (
                <label key={p.key} className={'import-row' + (p.has ? '' : ' empty') + (on[p.key] && p.has ? ' on' : '')}>
                  <input type="checkbox" disabled={!p.has} checked={on[p.key] && p.has} onChange={() => toggle(p.key)} />
                  <span><b>{p.label}</b><small>{p.has ? p.detail : 'Not in this file'}</small>
                    {on[p.key] && p.has && p.note && <em>{p.note}</em>}
                    {warn(p) && <em className="warn">{warn(p)}</em>}</span>
                </label>
              ))}
            </div>
          ))}
        </div>
        {anyVenue && <div className="import-keep">
          <label className="check"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />Keep it as a venue in the show folder</label>
          <label className="venue-name">Venue name<input value={venueName} onChange={(e) => setVenueName(e.target.value)} placeholder="e.g. Main hall" /></label>
        </div>}
        <div className="button-row"><Button onClick={apply} disabled={busy}>{busy ? 'Saving…' : 'Bring them in'}</Button><Button variant="ghost" onClick={onClose}>Cancel</Button></div>
      </div>
    </Modal>
  );
}
