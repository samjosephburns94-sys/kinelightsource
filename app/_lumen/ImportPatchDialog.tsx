'use client';
import { AlertTriangle, Check, FileSpreadsheet, Loader2, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useLumen } from './context';
import { buildImport, matchTypes, readPatch, rowClashes, universeSpan, type ImportOptions, type TypeMatch } from './importPatch';
import { searchProfiles } from './store';
import type { Profile } from './types';
import { Button, Modal } from './ui';

const modeLen = (p: Profile, i: number) => p.modes[i]?.channelNames?.length || p.modes[i]?.channels || 0;
const modeFor = (p: Profile, channels: number | null) => { if (channels == null) return 0; const i = p.modes.findIndex((_, k) => modeLen(p, k) === channels); return i >= 0 ? i : 0; };

/** Check a fixture list from a CSV file and patch it over the universes — into a new show, or the current one. */
export default function ImportPatchDialog({ text, fileName, onClose }: { text: string; fileName: string; onClose: () => void }) {
  const L = useLumen();
  const { show } = L;
  const parsed = useMemo(() => readPatch(text), [text]);
  const auto = useMemo(() => ('error' in parsed ? [] : matchTypes(parsed.rows, L.allProfiles)), [parsed, L.allProfiles]);
  const [picks, setPicks] = useState<Record<string, { profile: Profile | null; modeIndex: number }>>({});
  const [finding, setFinding] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const hasRig = show.fixtures.length > 0;
  const [o, setO] = useState<ImportOptions>({ mode: 'new', showName: fileName.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ') || 'New show', firstOutput: 0, groupsByLegend: true, keepNumbers: true });
  const set = (p: Partial<ImportOptions>) => setO((x) => ({ ...x, ...p }));

  if ('error' in parsed) return (
    <Modal title="Import fixture list" eyebrow={fileName} onClose={onClose}>
      <div className="detail-body"><p className="import-error"><AlertTriangle size={16} />{parsed.error}</p></div>
      <footer className="dialog-actions"><span /><Button variant="outline" onClick={onClose}>Close</Button></footer>
    </Modal>
  );

  const rows = parsed.rows;
  const types: TypeMatch[] = auto.map((t) => (picks[t.key] ? { ...t, ...picks[t.key] } : t));
  const missing = types.filter((t) => !t.profile);
  const avolitesLoaded = L.allProfiles.some((p) => p.source === 'Avolites');
  const unis = universeSpan(rows);
  const clashes = rowClashes(rows, types);
  const proto = L.networkForm.protocol;
  const outLabel = (n: number) => (proto === 'sacn' ? `sACN ${n + 1}` : `Art-Net ${n}`);
  const lenOf = (t: TypeMatch) => (t.profile ? modeLen(t.profile, t.modeIndex) : Math.max(1, t.channels || 1));
  // In "add" mode: lights in the file landing on addresses already used in this show.
  const overlaps = o.mode !== 'add' ? 0 : rows.filter((r) => {
    const t = types.find((x) => x.type === r.type && x.mode === r.mode && x.manufacturer === r.manufacturer); const n = t ? lenOf(t) : 1;
    return show.fixtures.some((f) => f.universe === r.universe - 1 && r.address <= f.address + f.channels - 1 && r.address + n - 1 >= f.address);
  }).length;
  const results = finding ? searchProfiles(L.allProfiles, query || types.find((t) => t.key === finding)?.type || '', 'All brands', 8) : [];

  const doImport = () => {
    if ((o.mode === 'new' || o.mode === 'replace') && hasRig && !window.confirm(o.mode === 'new' ? `Start the new show “${o.showName}”? The current show is replaced (a backup is kept in the showcontrol folder).` : 'Replace every light in this show with the ones in the file? Cues and looks for the old lights stop working.')) return;
    const r = buildImport(show, rows, types, o);
    L.setShow(() => r.show);
    if (o.mode !== 'add') { L.setProg(() => ({ levels: {}, vdim: {} })); L.select([]); }
    L.notify(`${r.added} fixture${r.added === 1 ? '' : 's'} patched over ${unis.length} universe${unis.length === 1 ? '' : 's'}${r.placeholders ? ` — ${r.placeholders} as plain channels (no profile found)` : ''}`);
    onClose();
    L.go('patch');
  };

  return (
    <Modal title="Import fixture list" eyebrow={`${fileName} · ${rows.length} fixtures · ${types.length} types`} onClose={onClose} wide>
      <div className="detail-body import-patch">
        <section className="import-where">
          <h3>Where to put it</h3>
          <div className="import-choices" role="radiogroup" aria-label="Where to put the fixtures">
            <label className={o.mode === 'new' ? 'on' : ''}><input type="radio" name="imode" checked={o.mode === 'new'} onChange={() => set({ mode: 'new' })} /><span><strong>New show</strong><small>A fresh show with just this rig</small></span></label>
            <label className={o.mode === 'replace' ? 'on' : ''}><input type="radio" name="imode" checked={o.mode === 'replace'} disabled={!hasRig} onChange={() => set({ mode: 'replace' })} /><span><strong>Replace the rig</strong><small>Keep this show's stage, pieces and settings</small></span></label>
            <label className={o.mode === 'add' ? 'on' : ''}><input type="radio" name="imode" checked={o.mode === 'add'} onChange={() => set({ mode: 'add' })} /><span><strong>Add to this show</strong><small>Alongside the {show.fixtures.length} lights already here</small></span></label>
          </div>
          {o.mode === 'new' && <label className="import-name">Show name<input value={o.showName} onChange={(e) => set({ showName: e.target.value })} /></label>}
        </section>

        <section>
          <h3>Universes and network</h3>
          <div className="import-unis">
            {unis.map((u) => {
              const here = rows.filter((r) => r.universe === u);
              const used = here.reduce((s, r) => { const t = types.find((x) => x.type === r.type && x.mode === r.mode && x.manufacturer === r.manufacturer); return s + (t ? lenOf(t) : 1); }, 0);
              const existing = o.mode === 'add' ? show.universes.find((x) => x.id === u - 1) : undefined;
              return <div key={u} className="import-uni"><strong>Universe {u}</strong><span>{here.length} lights · {used}/512 ch</span><em>→ {outLabel(existing ? existing.output : o.firstOutput + u - 1)}{existing ? ' (already set up)' : ''}</em></div>;
            })}
          </div>
          <label className="import-row">File's universe 1 is sent as
            <select value={o.firstOutput} onChange={(e) => set({ firstOutput: Number(e.target.value) })}>
              <option value={0}>{proto === 'sacn' ? 'sACN 1' : 'Art-Net 0'} (most consoles and nodes)</option>
              <option value={1}>{proto === 'sacn' ? 'sACN 2' : 'Art-Net 1'} (nodes that start at 1)</option>
            </select>
            <small>Sending {proto === 'sacn' ? 'sACN' : 'Art-Net'} — change the protocol and IP on <button className="link-btn" onClick={() => { onClose(); L.go('network'); }}>Output</button>.</small>
          </label>
        </section>

        <section>
          <h3>Fixture types <small>{types.length - missing.length} of {types.length} found in the library</small></h3>
          {missing.length > 0 && !avolitesLoaded && <p className="import-note"><AlertTriangle size={14} />Kinelight's Avolites library isn't loaded, so Titan fixture names may not be found. Restart Kinelight (it loads the library), or pick a similar profile below. Anything left unmatched keeps its addresses as plain channels.</p>}
          <div className="import-types">
            {types.map((t) => {
              const ok = t.profile && (t.channels == null || modeLen(t.profile, t.modeIndex) === t.channels);
              return (
                <div key={t.key} className={'import-type' + (t.profile ? '' : ' missing')}>
                  <span className="it-count">{t.count}×</span>
                  <div className="it-from"><strong>{t.type}</strong><small>{[t.manufacturer, t.mode].filter(Boolean).join(' · ')}{t.channels ? ` · ${t.channels} ch` : ''}</small></div>
                  <div className="it-to">
                    <select aria-label={`Profile for ${t.type}`} value={t.profile ? `${t.profile.manufacturer}|${t.profile.name}|${t.profile.source || ''}` : ''}
                      onChange={(e) => {
                        const v = e.target.value; if (v === '__find') { setFinding(t.key); setQuery(t.type); return; }
                        const s = t.suggestions.find((x) => `${x.profile.manufacturer}|${x.profile.name}|${x.profile.source || ''}` === v);
                        setPicks((p) => ({ ...p, [t.key]: s ? { profile: s.profile, modeIndex: s.modeIndex } : { profile: null, modeIndex: 0 } }));
                      }}>
                      <option value="">Not found — plain {Math.max(1, t.channels || 1)} channels</option>
                      {t.profile && !t.suggestions.some((s) => s.profile === t.profile) && <option value={`${t.profile.manufacturer}|${t.profile.name}|${t.profile.source || ''}`}>{t.profile.manufacturer} {t.profile.name}</option>}
                      {t.suggestions.map((s) => <option key={`${s.profile.manufacturer}|${s.profile.name}|${s.profile.source || ''}`} value={`${s.profile.manufacturer}|${s.profile.name}|${s.profile.source || ''}`}>{s.profile.manufacturer} {s.profile.name}{s.profile.source === 'Avolites' ? ' (Avolites)' : ''}</option>)}
                      <option value="__find">Search the library…</option>
                    </select>
                    {t.profile && t.profile.modes.length > 1 && <select aria-label={`Mode for ${t.type}`} value={t.modeIndex} onChange={(e) => setPicks((p) => ({ ...p, [t.key]: { profile: t.profile, modeIndex: Number(e.target.value) } }))}>
                      {t.profile.modes.map((m, i) => <option key={i} value={i}>{m.name} · {modeLen(t.profile!, i)} ch</option>)}
                    </select>}
                  </div>
                  <span className={'it-state ' + (ok ? 'good' : t.profile ? 'warn' : 'bad')} title={ok ? 'Matched' : t.profile ? 'Channel count differs from the file' : 'Not found'}>{ok ? <Check size={15} /> : <AlertTriangle size={15} />}</span>
                  {finding === t.key && <div className="it-find">
                    <label><Search size={14} /><input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name or brand" aria-label="Search the library" /></label>
                    <div>{results.map((p) => <button key={`${p.manufacturer}|${p.name}|${p.source}`} onClick={() => { setPicks((x) => ({ ...x, [t.key]: { profile: p, modeIndex: modeFor(p, t.channels) } })); setFinding(null); }}><strong>{p.name}</strong><small>{p.manufacturer}{p.source ? ` · ${p.source}` : ''} · {p.modes.map((m, i) => modeLen(p, i)).join('/')} ch</small></button>)}
                      {!results.length && <small className="muted-note">Nothing found</small>}</div>
                    <Button size="sm" variant="ghost" onClick={() => setFinding(null)}>Done</Button>
                  </div>}
                </div>
              );
            })}
          </div>
        </section>

        <section className="import-opts">
          <label><input type="checkbox" checked={o.groupsByLegend} onChange={(e) => set({ groupsByLegend: e.target.checked })} />Make a group for each legend (e.g. “Bar Left Wash”) shared by two or more lights</label>
          <label><input type="checkbox" checked={o.keepNumbers} onChange={(e) => set({ keepNumbers: e.target.checked })} />Keep the file's fixture numbers</label>
        </section>
        {(clashes > 0 || overlaps > 0) && <p className="import-note warn"><AlertTriangle size={14} />{clashes > 0 && `${clashes} light${clashes === 1 ? ' overlaps' : 's overlap'} another in the file. `}{overlaps > 0 && `${overlaps} land${overlaps === 1 ? 's' : ''} on addresses already used in this show.`} They're still patched — fix them on the Fixtures screen.</p>}
      </div>
      <footer className="dialog-actions">
        <span><FileSpreadsheet size={13} /> {rows.length} fixtures · {unis.length} universe{unis.length === 1 ? '' : 's'}{missing.length ? ` · ${missing.reduce((s, t) => s + t.count, 0)} as plain channels` : ''}</span>
        <Button onClick={doImport}>{o.mode === 'new' ? 'Create show and patch' : o.mode === 'replace' ? 'Replace the rig' : 'Add to show'}</Button>
      </footer>
    </Modal>
  );
}

/** A button that picks a CSV fixture list and opens the import check. */
export function ImportPatchButton({ variant = 'outline', label = 'Import fixture list' }: { variant?: 'outline' | 'default' | 'ghost'; label?: string }) {
  const L = useLumen();
  const [file, setFile] = useState<{ text: string; name: string } | null>(null);
  const [reading, setReading] = useState(false);
  const [failed, setFailed] = useState<{ name: string; why: string } | null>(null);
  const pick = () => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = '.csv,.txt,.tsv,.pdf,text/csv,application/pdf';
    input.onchange = async () => {
      const f = input.files?.[0]; if (!f) return;
      if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') {
        setReading(true);
        try { const { pdfToPatchCsv } = await import('./pdfPatch'); setFile({ text: await pdfToPatchCsv(f), name: f.name }); }
        catch (e) { setFailed({ name: f.name, why: e instanceof Error ? e.message : String(e) }); }
        finally { setReading(false); }
        return;
      }
      try { setFile({ text: await f.text(), name: f.name }); } catch { L.notify(`Couldn't read ${f.name}`); }
    };
    input.click();
  };
  return <>
    <Button variant={variant} onClick={pick} disabled={reading} title="A patch list as CSV or PDF — an Avolites Titan Fixtures export, a Lightwright / Vectorworks / grandMA patch sheet, or any table with Fixture (or Type), Mode, Universe and Address columns">{reading ? <Loader2 size={15} className="spin" /> : <FileSpreadsheet size={15} />}{reading ? 'Reading PDF…' : label}</Button>
    {file && <ImportPatchDialog text={file.text} fileName={file.name} onClose={() => setFile(null)} />}
    {failed && (
      <Modal title="Import fixture list" eyebrow={failed.name} onClose={() => setFailed(null)}>
        <div className="detail-body"><p className="import-error"><AlertTriangle size={16} />{failed.why}</p></div>
        <footer className="dialog-actions"><span /><Button variant="outline" onClick={() => setFailed(null)}>Close</Button></footer>
      </Modal>
    )}
  </>;
}
