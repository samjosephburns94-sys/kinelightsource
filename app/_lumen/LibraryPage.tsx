'use client';
import { Copy, FolderUp, Pencil, Plus, RefreshCw, Search, Sparkles, Trash2, Upload, Wrench } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { profileFromOfl } from '../../server/ofl-profile.mjs';
import { useLumen, usePageMenu } from './context';
import { kindFor, kindLabels, rolesFor, modeChannelNames } from './roles';
import { searchProfiles } from './store';
import type { FixtureKind, Profile } from './types';
import { Button, Empty, PageHead } from './ui';

const ALL = 'All brands';
const LIMIT = 400;
const kindOrder: FixtureKind[] = ['mover', 'wash', 'par', 'bar', 'strobe', 'dimmer', 'sfx', 'other'];
const shortKind: Record<FixtureKind, string> = { mover: 'moving', wash: 'wash', par: 'par', bar: 'bar', strobe: 'strobe', dimmer: 'dimmer', sfx: 'SFX', other: 'other' };
const kindCache = new WeakMap<Profile, FixtureKind>();
function kindOf(p: Profile): FixtureKind {
  const hit = kindCache.get(p); if (hit) return hit;
  // Judge the type from the fullest mode — small modes are often just a macro or dimmer channel.
  const mode = [...p.modes].sort((a, b) => (b.channelNames?.length || b.channels) - (a.channelNames?.length || a.channels))[0];
  const k = kindFor(p.categories, mode ? rolesFor(modeChannelNames(p, mode), p.roles) : [], p.name, p.manufacturer);
  kindCache.set(p, k); return k;
}

function ProfileCard({ p, kind }: { p: Profile; kind: FixtureKind }) {
  const L = useLumen();
  const custom = p.source === 'Custom';
  return (
    <article className="profile-card" onContextMenu={(e) => L.openMenu(e, `${p.manufacturer} ${p.name}`, [
      { label: 'Patch…', run: () => L.openPatch(p) },
      ...(custom ? [{ label: 'Edit', run: () => L.openProfileBuilder(p) }] : []),
      { label: 'Edit a copy', run: () => L.openProfileBuilder({ ...p, name: `${p.name} (copy)`, source: 'Custom', manufacturerKey: 'custom', fixtureKey: `${p.fixtureKey}-copy-${Date.now()}` }) },
      ...(custom ? ['sep' as const, { label: `Delete ${p.name}`, danger: true, run: () => { if (window.confirm(`Delete your profile “${p.name}”? Lights already patched keep their channels.`)) { L.setShow((s) => ({ ...s, customProfiles: s.customProfiles.filter((x) => x !== p) })); L.notify(`${p.name} deleted`); } } }] : []),
    ])}>
      <button className="profile-main" onClick={() => L.openPatch(p)}>
        <div className={'library-icon legend-bg-' + kind}><Sparkles size={17} /></div>
        <div><span>{p.manufacturer}{custom && <em>Yours</em>}</span><strong>{p.name}</strong><small>{p.modes.length} mode{p.modes.length > 1 ? 's' : ''} · {p.modes.map((m) => m.channelNames?.length || m.channels).join('/')}ch</small></div>
        <Plus size={18} />
      </button>
      <div className="profile-actions">
        {custom ? <>
          <button title="Edit" onClick={() => L.openProfileBuilder(p)}><Pencil size={13} /></button>
          <button title="Delete" onClick={() => { L.setShow((s) => ({ ...s, customProfiles: s.customProfiles.filter((x) => x !== p) })); L.notify(`${p.name} deleted`); }}><Trash2 size={13} /></button>
        </> : <button title="Edit a copy" onClick={() => L.openProfileBuilder({ ...p, name: `${p.name} (copy)`, source: 'Custom', manufacturerKey: 'custom', fixtureKey: `${p.fixtureKey}-copy-${Date.now()}` })}><Copy size={13} /></button>}
      </div>
    </article>
  );
}

export default function LibraryPage() {
  const L = useLumen();
  const [query, setQuery] = useState('');
  const [brand, setBrandState] = useState(ALL);
  // Jump back to the top whenever you open a different manufacturer.
  const setBrand = (b: string) => { setBrandState(b); window.scrollTo({ top: 0 }); requestAnimationFrame(() => document.querySelector('.brand-item.active')?.scrollIntoView({ block: 'nearest' })); };
  const [source, setSource] = useState<'all' | 'custom'>('all');
  const [syncing, setSyncing] = useState(false);
  const upload = useRef<HTMLInputElement>(null);
  const [brandFilter, setBrandFilter] = useState('');
  const withKind = useMemo(() => L.allProfiles.map((p) => ({ p, kind: kindOf(p) })), [L.allProfiles]);
  // manufacturer → fixture type → count, for the brand list and brand cards
  const byBrand = useMemo(() => {
    const m = new Map<string, Map<FixtureKind, number>>();
    for (const { p, kind } of withKind) { if (!m.has(p.manufacturer)) m.set(p.manufacturer, new Map()); const k = m.get(p.manufacturer)!; k.set(kind, (k.get(kind) || 0) + 1); }
    return m;
  }, [withKind]);
  const brandCounts = useMemo(() => [...byBrand.entries()].map(([b, k]) => [b, [...k.values()].reduce((a, c) => a + c, 0)] as [string, number]).sort((a, b) => a[0].localeCompare(b[0])), [byBrand]);
  const pool = source === 'custom' ? L.show.customProfiles : L.allProfiles;
  const results = useMemo(() => searchProfiles(pool, query, brand, LIMIT + 1), [pool, query, brand]);
  const truncated = results.length > LIMIT;
  const showBrandGrid = source === 'all' && brand === ALL && !query.trim();
  // Group results: manufacturer (A–Z) → fixture type (movers first) → fixtures (A–Z)
  const grouped = useMemo(() => {
    const out = new Map<string, Map<FixtureKind, { p: Profile; kind: FixtureKind }[]>>();
    for (const p of results.slice(0, LIMIT)) {
      const kind = kindOf(p);
      if (!out.has(p.manufacturer)) out.set(p.manufacturer, new Map());
      const k = out.get(p.manufacturer)!;
      if (!k.has(kind)) k.set(kind, []);
      k.get(kind)!.push({ p, kind });
    }
    return [...out.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([m, k]) => [m, new Map([...k.entries()].sort((a, b) => kindOrder.indexOf(a[0]) - kindOrder.indexOf(b[0])).map(([kk, l]) => [kk, l.sort((x, y) => x.p.name.localeCompare(y.p.name))]))] as [string, Map<FixtureKind, { p: Profile; kind: FixtureKind }[]>]);
  }, [results]);

  async function bridgeCall(path: string, ok: (v: { count: number }) => string, fail: string) {
    setSyncing(true);
    try {
      const r = await fetch(`${L.bridgeBase()}${path}`, { method: 'POST' }); const v = (await r.json()) as { count: number; error?: string };
      if (!r.ok) throw Error(v.error);
      const fresh = (await fetch(`${L.bridgeBase()}/fixtures`).then((x) => x.json())) as Profile[];
      L.setProfiles(fresh); L.notify(ok(v));
    } catch { L.notify(fail); } finally { setSyncing(false); }
  }

  async function importFile(file?: File) {
    if (!file) return;
    try {
      const value = JSON.parse(await file.text());
      const profile = profileFromOfl(value, 'custom', file.name.replace(/\.json$/i, ''), value.manufacturer || value.manufacturerName || 'Imported') as Profile;
      if (!profile.modes.length) throw Error('no modes');
      L.setShow((s) => ({ ...s, customProfiles: [...s.customProfiles, { ...profile, manufacturerKey: 'custom', source: 'Custom' }] }));
      L.notify(`${profile.name} imported to your profiles`);
    } catch { L.notify('Choose an Open Fixture Library .json profile'); }
  }

  usePageMenu(() => [
    { label: 'Create a profile', run: () => L.openProfileBuilder(null) },
    { label: 'Import a .json profile…', run: () => upload.current?.click() },
    { label: 'Download the Open Fixture Library', disabled: syncing, run: () => bridgeCall('/sync-library', (v) => `${v.count} profiles downloaded from Open Fixture Library`, 'Restart Kinelight on this Mac to refresh the library') },
  ]);
  return (
    <div className="page">
      <PageHead eyebrow="FIXTURE PROFILES" title="Library" text={`${L.allProfiles.length.toLocaleString()} profiles with exact channel orders. Can't find yours? Type it in.`}>
        <Button variant="outline" disabled={syncing} onClick={() => bridgeCall('/sync-library', (v) => `${v.count} profiles downloaded from Open Fixture Library`, 'Restart Kinelight on this Mac to refresh the library')}><RefreshCw size={15} />{syncing ? 'Working…' : 'Refresh OFL'}</Button>
        <Button variant="outline" disabled={syncing} onClick={() => bridgeCall('/import-avolites', (v) => `${v.count.toLocaleString()} Avolites fixtures imported`, 'Keep TitanFixtureLibrary.exe in Downloads and run the bridge')}><FolderUp size={15} />Avolites</Button>
        <Button variant="outline" onClick={() => upload.current?.click()}><Upload size={15} />Import .json</Button>
        <Button onClick={() => L.openProfileBuilder(null)}><Wrench size={15} />Create profile</Button>
        <input ref={upload} hidden type="file" accept=".json,application/json" onChange={(e) => { importFile(e.target.files?.[0]); e.target.value = ''; }} />
      </PageHead>

      <div className="library-layout">
        <aside className="brand-list">
          <div className="search-wrap small"><Search size={14} /><input value={brandFilter} onChange={(e) => setBrandFilter(e.target.value)} placeholder="Find a manufacturer" aria-label="Find a manufacturer" /></div>
          <button className={'brand-item' + (brand === ALL && source === 'all' ? ' active' : '')} onClick={() => { setBrand(ALL); setSource('all'); }}><span>All manufacturers</span><small>{L.allProfiles.length}</small></button>
          <button className={'brand-item mine' + (source === 'custom' ? ' active' : '')} onClick={() => { setSource('custom'); setBrand(ALL); }}><span>Your profiles</span><small>{L.show.customProfiles.length}</small></button>
          <div className="brand-scroll">{brandCounts.filter(([b]) => b.toLowerCase().includes(brandFilter.toLowerCase())).map(([b, n]) => (
            <button key={b} className={'brand-item' + (brand === b && source === 'all' ? ' active' : '')} onClick={() => { setBrand(b); setSource('all'); }}><span>{b}</span><small>{n}</small></button>
          ))}</div>
        </aside>

        <section className="library-main">
          <div className="library-toolbar">
            <div className="search-wrap"><Search size={17} /><input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={brand === ALL ? 'Search every fixture — try “aura”, “par”, “moving head”…' : `Search ${brand} fixtures…`} aria-label="Search fixtures" /></div>
            {brand !== ALL && <Button variant="ghost" onClick={() => setBrand(ALL)}>All manufacturers</Button>}
          </div>

          {showBrandGrid ? <div className="brand-grid">{brandCounts.map(([b, n]) => {
            const kinds = byBrand.get(b)!;
            return <button key={b} className="brand-card" onClick={() => setBrand(b)}>
              <strong>{b}</strong><small>{n} fixture{n > 1 ? 's' : ''}</small>
              <span>{kindOrder.filter((k) => kinds.has(k)).map((k) => <i key={k} className={'kind-chip legend-bg-' + k} title={kindLabels[k]}>{kinds.get(k)} {shortKind[k]}</i>)}</span>
            </button>;
          })}</div>
          : !grouped.length ? <Empty icon={source === 'custom' ? <Wrench size={20} /> : <Search size={20} />} title={source === 'custom' ? 'No profiles of your own yet' : `Nothing matches “${query}”`} text={source === 'custom' ? 'Build one by typing its channels, or start from a template like RGBW or Moving head.' : 'Check the spelling, or type the fixture in yourself.'}>
            <Button onClick={() => L.openProfileBuilder(null)}><Wrench size={14} />Create profile</Button>
          </Empty>
          : grouped.map(([maker, kinds]) => (
            <div className="maker-block" key={maker}>
              {(brand === ALL || source === 'custom') && <h2 className="maker-head"><button onClick={() => { setBrand(maker); setSource('all'); }}>{maker}</button><small>{[...kinds.values()].reduce((n, l) => n + l.length, 0)}</small></h2>}
              {[...kinds.entries()].map(([kind, list]) => (
                <div className="kind-block" key={kind}>
                  <h3><i className={'kind-dot legend-' + kind} />{kindLabels[kind]}<em>{list.length}</em></h3>
                  <div className="profile-grid">{list.map(({ p, kind: k }) => <ProfileCard key={p.manufacturerKey + '/' + p.fixtureKey + p.name} p={p} kind={k} />)}</div>
                </div>
              ))}
            </div>
          ))}
          {truncated && <p className="muted-note">Showing the first {LIMIT} matches — type more to narrow it down.</p>}
        </section>
      </div>
    </div>
  );
}
