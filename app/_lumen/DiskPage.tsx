'use client';
import { Archive, Clock, FolderOpen, FolderSearch, HardDrive, RefreshCw, Save, SaveAll } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { showMedia, showName } from './collate';
import { useLumen, usePageMenu } from './context';
import {
  saveVenue, applyAppSettings, autosaveMinutes, autosaveState, chooseShowFolder, syncMedia, diskFolder, listShowFiles, OldBridge, readShowFile, revealInFinder, saveToFolder, setAutosaveMinutes,
  type DiskFile, type DiskFolder,
} from './diskStore';
import { BackupsCard } from './RemoteSettings';
import { normaliseShow } from './store';
import type { NetworkForm, Programmer } from './types';
import { Button, PageHead, Segmented } from './ui';

const when = (iso: string) => new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const kb = (b: number) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);

/**
 * Disk: first choose a show folder on this Mac. Then Save / Save as put the show in Shows/<date>/, Open lists every
 * show saved there, Autosave drops a copy in Autosaves/ every 15, 30 or 60 minutes, and Collate copies each piece's
 * song and videos into Media/<show>/<act>/<piece>/ (songs and videos added on Shows are copied there straight away).
 */
export default function DiskPage() {
  const L = useLumen();
  const { show } = L;
  const [folder, setFolder] = useState<DiskFolder | null>(null);
  const [problem, setProblem] = useState('');
  const [files, setFiles] = useState<DiskFile[]>([]);
  const [tab, setTab] = useState<'shows' | 'autosave'>('shows');
  const [lastSave, setLastSave] = useState<{ rel: string; at: number } | null>(null);
  const [auto, setAuto] = useState(0);
  const [busy, setBusy] = useState<{ done: number; total: number; what: string } | null>(null);
  const [collated, setCollated] = useState<Awaited<ReturnType<typeof syncMedia>> | null>(null);
  const media = useMemo(() => showMedia(show).filter((m) => m.kind !== 'tracking'), [show]);
  const ready = !!folder?.path && folder.exists;

  const refresh = useCallback(async () => {
    try {
      const f = await diskFolder(); setFolder(f); setProblem('');
      if (f.path && f.exists) setFiles(await listShowFiles());
    } catch (e) { setProblem(e instanceof OldBridge ? e.message : e instanceof Error ? e.message : 'Could not reach the show folder'); }
  }, []);
  useEffect(() => { const t = setTimeout(() => { void refresh(); setAuto(autosaveMinutes()); }, 0); return () => clearTimeout(t); }, [refresh]);

  const choose = async () => {
    try { const r = await chooseShowFolder(); if (r.path) { L.notify(`Show folder: ${r.name} — Shows, Autosaves and Media folders are inside`); await refresh(); } }
    catch (e) { L.notify(e instanceof Error ? e.message : 'Could not choose a folder'); }
  };
  const save = async (asName?: string) => {
    try {
      const r = await saveToFolder(show, L.prog, { name: asName, network: L.networkForm });
      // The venue goes to its own folder too (Venues/<name>), so it can be loaded into other shows.
      const v = show.venue?.name ? await saveVenue(show, show.venue.name, L.networkForm).catch(() => null) : null;
      setLastSave({ rel: r.rel, at: Date.now() }); L.notify(`Saved — ${r.rel}${v ? ` · venue in ${v.rel.split('/').slice(0, 2).join('/')}` : ''}`); void refresh();
    } catch (e) { L.notify(e instanceof Error ? e.message : 'Could not save'); }
  };
  const saveAs = () => { const n = window.prompt('Save the show as', showName(show)); if (n && n.trim()) void save(n.trim()); };
  const open = async (f: DiskFile) => {
    if (!window.confirm(`Open “${f.name}” (saved ${when(f.savedAt)})? The show on screen is replaced — save it first if you want to keep it. History can bring it back this session.`)) return;
    try {
      const r = await readShowFile(f.rel);
      const next = normaliseShow(r.data.show || r.data);
      L.setShow(() => next);
      const prog = r.data.programmer as Programmer | undefined; if (prog?.levels) L.setProg(() => prog);
      const d = r.data as { settings?: Record<string, string>; venue?: { network?: NetworkForm } };
      let extra = '';
      if ((d.settings || d.venue?.network) && window.confirm('This save also has the venue’s output set-up (nodes, universes, Art-Net / sACN) and the app’s settings (look, busk, MIDI, tracking…). Use those too?\n\nOK = use them · Cancel = keep this Mac’s')) {
        if (d.settings) applyAppSettings(d.settings);
        if (d.venue?.network) { const n = { ...L.networkForm, ...d.venue.network }; L.setNetworkForm(n); await fetch(`${L.bridgeBase()}/settings`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(n) }).catch(() => {}); }
        if (d.settings?.['lumen-theme'] === 'light' || d.settings?.['lumen-theme'] === 'dark') L.setTheme(d.settings['lumen-theme'] as 'light' | 'dark');
        extra = ' with its venue and settings (some settings show after a restart)';
      }
      L.notify(`Opened ${f.name}${extra} — ${next.fixtures.length} fixtures`);
    } catch (e) { L.notify(e instanceof Error ? e.message : 'Could not open that show'); }
  };
  const setAutosave = (n: number) => { setAutosaveMinutes(n); setAuto(n); L.notify(n ? `Autosave every ${n === 60 ? 'hour' : `${n} minutes`} into Autosaves` : 'Autosave off'); };
  usePageMenu(() => [
    { label: 'Save', run: () => { void save(); } },
    { label: 'Save as…', run: saveAs },
    { label: 'Refresh the list', run: () => { void refresh(); } },
  ]);
  const collate = async () => {
    setCollated(null); setBusy({ done: 0, total: 1, what: 'Starting' });
    try { const r = await syncMedia(show, (done, total, what) => setBusy({ done, total, what })); setCollated(r); L.notify(`Collated: ${r.copied} copied in, ${r.moved} moved, ${r.total - r.copied - r.missing.length} already in place${r.missing.length ? `, ${r.missing.length} missing` : ''}`); }
    catch (e) { L.notify(e instanceof Error ? e.message : 'Could not collate'); }
    finally { setBusy(null); }
  };

  const list = files.filter((f) => f.where === tab);
  const byDay = list.reduce<Record<string, DiskFile[]>>((m, f) => { const d = f.where === 'shows' ? f.rel.split('/')[1] || '' : new Date(f.savedAt).toISOString().slice(0, 10); (m[d] ||= []).push(f); return m; }, {});

  return (
    <div className="page disk-page">
      <PageHead eyebrow="DISK" title="Disk" text="Choose a show folder on this Mac, then save into it. Saves go in dated folders, autosaves in their own folder, and every song and video in a folder for its show, act and piece." />

      {problem && <div className="safety-note"><span>{problem}</span></div>}

      <section className={'disk-folder' + (ready ? ' set' : '')}>
        <span className="disk-step">1</span>
        <HardDrive size={20} />
        <div>{ready ? <><b>{folder!.name}</b><small>{folder!.path}</small></> : <><b>{folder?.path ? 'Show folder not found' : 'Choose a show folder'}</b><small>{folder?.path ? `${folder.path} isn’t there any more — choose it again` : 'Shows, Autosaves and Media are made inside it'}</small></>}</div>
        {ready && <Button variant="ghost" size="sm" onClick={() => revealInFinder()}><FolderSearch size={14} />Show in Finder</Button>}
        <Button variant={ready ? 'outline' : 'default'} onClick={choose}><FolderOpen size={15} />{ready ? 'Change…' : 'Choose show folder…'}</Button>
      </section>

      <div className={'disk-grid' + (ready ? '' : ' disabled')}>
        <section className="disk-card">
          <h2><Save size={16} />Save</h2>
          <div className="disk-save-row">
            <button className="disk-big" onClick={() => save()} disabled={!ready}><Save size={20} /><span><b>Save</b><small>Show, cues, venue &amp; settings → Shows / today’s date</small></span></button>
            <button className="disk-big" onClick={saveAs} disabled={!ready}><SaveAll size={20} /><span><b>Save as…</b><small>Give it a name</small></span></button>
          </div>
          {lastSave && <p className="muted-note">Saved {new Date(lastSave.at).toLocaleTimeString()} — {lastSave.rel} <button className="link-btn" onClick={() => revealInFinder(lastSave.rel)}>Show in Finder</button></p>}
          <div className="disk-auto">
            <Clock size={16} /><span><b>Autosave</b><small>{auto ? `Every ${auto === 60 ? 'hour' : `${auto} minutes`} into Autosaves (when something changed)${autosaveState.lastAt ? ` · last ${new Date(autosaveState.lastAt).toLocaleTimeString()}` : ''}` : 'Off'}</small></span>
            <Segmented value={String(auto)} onChange={(v) => setAutosave(Number(v))} options={[['0', 'Off'], ['15', '15 min'], ['30', '30 min'], ['60', '1 hour']]} />
          </div>
          {auto > 0 && !ready && <p className="warn-text">Autosave needs a show folder.</p>}
        </section>

        <section className="disk-card">
          <h2><Archive size={16} />Collate</h2>
          <p className="muted-note">Copies every piece’s song, back-wall video and rehearsal video into <b>Media / {showName(show)} / act / piece</b>. It keeps itself up to date: add a song or video, rename a show, act or piece, or move pieces around, and the folders follow by themselves a moment later — nothing is copied twice. Collate catches up anything added before the folder was chosen.</p>
          <div className="button-row">
            <Button onClick={collate} disabled={!ready || !!busy}><Archive size={15} />Collate {media.length} file{media.length === 1 ? '' : 's'}</Button>
            {ready && <Button variant="ghost" size="sm" onClick={() => revealInFinder('Media')}><FolderSearch size={14} />Open Media</Button>}
          </div>
          {busy && <div className="collate-progress"><i style={{ width: `${Math.round((busy.done / Math.max(1, busy.total)) * 100)}%` }} /><span>{busy.what} — {busy.done} of {busy.total}</span></div>}
          {collated && <div className="collate-done"><b>{collated.copied} copied in · {collated.moved} moved · {collated.total - collated.copied - collated.missing.length} already in place</b>
            {collated.missing.length > 0 && <small className="warn-text">Not found in this browser or the backups: {collated.missing.join(', ')} — add them again on Shows.</small>}</div>}
        </section>
      </div>

      <section className={'disk-card disk-open' + (ready ? '' : ' disabled')}>
        <div className="disk-open-head"><h2><FolderOpen size={16} />Open</h2>
          <Segmented value={tab} onChange={setTab} options={[['shows', `Saved shows (${files.filter((f) => f.where === 'shows').length})`], ['autosave', `Autosaves (${files.filter((f) => f.where === 'autosave').length})`]]} />
          <Button variant="ghost" size="sm" onClick={refresh} disabled={!ready}><RefreshCw size={14} />Refresh</Button></div>
        {!ready ? <p className="muted-note">Choose a show folder to see the shows saved in it.</p>
          : !list.length ? <p className="muted-note">{tab === 'shows' ? 'Nothing saved yet — press Save.' : 'No autosaves yet — turn Autosave on above.'}</p>
          : Object.entries(byDay).map(([day, fs]) => <div key={day} className="disk-day">
            <h3>{day ? new Date(day + 'T12:00').toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : 'Other'}</h3>
            {fs.map((f) => <div key={f.rel} className="disk-file" onContextMenu={(e) => L.openMenu(e, f.name, [
              { label: 'Open', run: () => open(f) },
              { label: 'Show in Finder', run: () => revealInFinder(f.rel) },
            ])}>
              <span><b>{f.name}</b><small>{when(f.savedAt)} · {kb(f.bytes)}</small></span>
              <button className="link-btn" onClick={() => revealInFinder(f.rel)}>Finder</button>
              <Button size="sm" variant="outline" onClick={() => open(f)}>Open</Button>
            </div>)}
          </div>)}
      </section>

      <BackupsCard />
    </div>
  );
}
