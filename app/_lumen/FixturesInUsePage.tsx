'use client';
/**
 * Fixtures in use: every type of light in the show (maker, model and mode), how many and which numbers.
 * Change a type's profile or mode, control every one of its channels, and see its gobo wheels and prism with pictures.
 * Set a channel's home value: where it sits when no cue or programmer value has it (a flower effect off, a mode channel).
 * Park a channel and its value is always sent — whatever the cues, effects, masters or blackout say — until it's unparked.
 * Update gobos fetches each type's gobo layout and pictures: QLC+'s fixtures (a picture per slot for ~900 lights),
 * the Open Fixture Library (its latest wheel layout), then the closest gobo by name. Right-click a gobo for your own picture.
 */
import { ChevronDown, ChevronRight, House, Images, Lightbulb, Lock, LockOpen, RefreshCw, Search, SlidersHorizontal, TriangleAlert } from 'lucide-react';
import { useMemo, useState } from 'react';
import { fineChannels, parkChannel, parkedCount } from './chanOut';
import { useLumen } from './context';
import { baseValues } from './engine';
import { bestMode, modeChs } from './FixLayouts';
import { roleLabel } from './FixtureWindow';
import { goboKey } from './gobos';
import { editFixtures } from './prog';
import { fixtureRoles, standardHome } from './roles';
import { cleanRanges, fixtureFromProfile, withHomeSet } from './store';
import type { ChanRange, Fixture, Profile, Role } from './types';
import { Button, Empty, PageHead } from './ui';
import { WheelChannels } from './WheelCards';

type Type = { key: string; f: Fixture; list: Fixture[] };
type Result = { how: string | null; oflName: string | null; qlcName: string | null; pics: number };

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const words = (s: string) => norm(s).split(/[^a-z0-9]+/).filter(Boolean);
/** "101–108, 201, 204" */
function fidList(list: Fixture[]) {
  const n = [...list.map((f) => f.fid)].sort((a, b) => a - b), out: string[] = [];
  for (let i = 0; i < n.length; ) { let j = i; while (j + 1 < n.length && n[j + 1] === n[j] + 1) j++; out.push(j > i ? `${n[i]}–${n[j]}` : `${n[i]}`); i = j + 1; }
  return out.join(', ');
}
const isGoboRole = (r: Role, name: string) => r === 'gobo' || r === 'goboRotation' || (/gobo/i.test(name) && r !== 'control' && r !== 'speed');
const slotRanges = (rs: ChanRange[] | undefined) => (rs || []).filter((r) => (r.t === 'slot' || r.t === 'open') && !r.c && !/\(split\)|→/.test(r.l));

export default function FixturesInUsePage() {
  const L = useLumen();
  const types = useMemo(() => {
    const m = new Map<string, Type>();
    for (const f of L.show.fixtures) {
      if (f.kind === 'sfx') continue;
      const k = `${f.manufacturer}|${f.model}|${f.mode}|${f.channels}`;
      const t = m.get(k); if (t) t.list.push(f); else m.set(k, { key: k, f, list: [f] });
    }
    return [...m.values()].sort((a, b) => Math.min(...a.list.map((f) => f.fid)) - Math.min(...b.list.map((f) => f.fid)));
  }, [L.show.fixtures]);
  const [busy, setBusy] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, Result>>({});

  async function updateGobos(only?: Type) {
    const list = only ? [only] : types;
    setBusy(only ? only.key : 'all');
    const slow = window.setTimeout(() => L.notify('Downloading the fixture libraries — the first time takes a minute or two…'), 4000);
    try {
      const req = list.map((t) => {
        const p = L.allProfiles.find((x) => x.manufacturer === t.f.manufacturer && x.name === t.f.model);
        const roles = fixtureRoles(t.f);
        const wheels = t.f.channelNames.map((name, i) => ({ name, i })).filter(({ name, i }) => isGoboRole(roles[i], name) && slotRanges(t.f.ranges?.[i]).length)
          .map(({ name, i }) => ({ name, slots: slotRanges(t.f.ranges?.[i]).map((r) => ({ l: r.l, d: r.d })) }));
        return { key: t.key, manufacturer: t.f.manufacturer, model: t.f.model, ...(p?.source === 'OFL' ? { manufacturerKey: p.manufacturerKey, fixtureKey: p.fixtureKey } : {}), wheels };
      });
      const r = await fetch(`${L.bridgeBase()}/gobos/update`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ types: req }) });
      const v = await r.json() as { error?: string; qlc?: boolean; types: { key: string; how: string | null; oflName: string | null; qlcName: string | null; profile: Profile | null; pics: Record<string, Record<string, string>> }[] };
      if (!r.ok) throw Error(v.error || 'failed');
      const res: Record<string, Result> = {};
      let pics = 0, withPics = 0;
      L.setShow((s) => {
        const goboPics = { ...(s.goboPics || {}) };
        const newRanges = new Map<string, Record<string, ChanRange[]>>();
        for (const t of v.types) {
          const type = list.find((x) => x.key === t.key); if (!type) continue;
          // The OFL's own copy of this light: its latest wheel layout.
          if (t.how === 'ofl' && t.profile?.ranges) newRanges.set(t.key, t.profile.ranges);
          let n = 0;
          for (const [ch, m] of Object.entries(t.pics || {})) for (const [label, url] of Object.entries(m)) {
            const k = goboKey(type.f, ch, label);
            if (goboPics[k]?.startsWith('data:')) continue; // your own picture stays
            goboPics[k] = url; n++;
          }
          pics += n; if (n) withPics++;
          res[t.key] = { how: t.how, oflName: t.oflName, qlcName: t.qlcName, pics: n };
        }
        const fixtures = s.fixtures.map((f) => {
          const nr = newRanges.get(`${f.manufacturer}|${f.model}|${f.mode}|${f.channels}`); if (!nr) return f;
          const ranges: Record<number, ChanRange[]> = { ...(f.ranges || {}) };
          f.channelNames.forEach((n, i) => { if (nr[n]) ranges[i] = nr[n]; });
          return { ...f, ranges: cleanRanges(ranges) };
        });
        return { ...s, goboPics, fixtures };
      });
      setResults((x) => ({ ...x, ...res }));
      const none = list.length - withPics;
      L.notify(pics ? `${pics} gobo picture${pics === 1 ? '' : 's'} for ${withPics} of ${list.length} light type${list.length === 1 ? '' : 's'}${none ? ` — ${none} had none online: right-click a gobo to use your own` : ''}` : 'No gobo pictures found online for these lights — right-click a gobo to use your own picture');
    } catch { L.notify('Couldn’t update gobos — is Kinelight’s bridge running and the Mac online?'); }
    finally { window.clearTimeout(slow); setBusy(null); }
  }

  const parked = L.show.fixtures.reduce((n, f) => n + (f.kind === 'sfx' ? 0 : parkedCount(f)), 0);
  const unparkAll = () => { L.setShow((s) => ({ ...s, fixtures: s.fixtures.map((f) => (f.park ? { ...f, park: undefined } : f)) })); L.notify('Everything unparked — the cues have those channels back. Undo parks them again'); };
  return (
    <div className="page fiu-page">
      <PageHead eyebrow="FIXTURES" title="Fixtures in use" text="Every type of light in this show. Change a type’s profile or mode, control each of its channels (and park them), and see its gobos and prism.">
        {parked > 0 && <Button variant="outline" onClick={unparkAll} title="Let every parked channel go back to the cues"><LockOpen size={15} />Unpark all ({parked})</Button>}
        <Button onClick={() => updateGobos()} disabled={!!busy || !types.length} title="Fetch each light’s gobo layout and pictures (QLC+ and the Open Fixture Library)"><RefreshCw size={15} className={busy === 'all' ? 'spin' : ''} />{busy === 'all' ? 'Updating gobos…' : 'Update gobos'}</Button>
      </PageHead>
      {!types.length ? <Empty icon={<Lightbulb size={20} />} title="No lights in this show yet" text="Add lights from the library or the patch."><Button onClick={() => L.go('library')}>Open library</Button></Empty> :
        <div className="fiu-list">{types.map((t) => <TypeCard key={t.key} t={t} busy={busy === t.key || busy === 'all'} result={results[t.key]} onUpdate={() => updateGobos(t)} />)}</div>}
    </div>
  );
}

function TypeCard({ t, busy, result, onUpdate }: { t: Type; busy: boolean; result?: Result; onUpdate: () => void }) {
  const L = useLumen();
  const [open, setOpen] = useState(false);
  const [changing, setChanging] = useState(false);
  const [only, setOnly] = useState<number | null>(null);
  const f = t.f, roles = fixtureRoles(f);
  const targets = only == null ? t.list : t.list.filter((x) => x.id === only);
  const profile = L.allProfiles.find((p) => p.manufacturer === f.manufacturer && p.name === f.model);
  const goboNames = f.channelNames.filter((n, i) => isGoboRole(roles[i], n) && (f.ranges?.[i]?.length || 0) > 0);
  const prismNames = f.channelNames.filter((n, i) => roles[i] === 'prism' && (f.ranges?.[i]?.length || 0) > 0);
  const wheelNames = f.channelNames.filter((n, i) => !goboNames.includes(n) && !prismNames.includes(n) && (f.ranges?.[i]?.length || 0) > 0 && roles[i] !== 'control');
  const set = (i: number, n: number) => L.setProg((p) => editFixtures(p, targets, (_x, v) => { v[i] = n; }));
  const values = baseValues(targets[0] || f, L.prog);
  const fines = fineChannels(f);
  const chName = (i: number) => f.channelNames[i] || `Channel ${i + 1}`;
  const lights = (n: number) => `${n} light${n === 1 ? '' : 's'}`;
  /** Park channel i on the lights being controlled: at `n`, or (left out) at what each one is sending right now. */
  const park = (i: number, n?: number) => {
    const ids = new Set(targets.map((x) => x.id));
    const now = new Map(targets.map((x) => [x.id, n ?? L.stageEngine.output.get(x.id)?.[i] ?? baseValues(x, L.prog)[i] ?? 0]));
    L.setShow((s) => ({ ...s, fixtures: s.fixtures.map((x) => (ids.has(x.id) ? parkChannel(x, i, now.get(x.id) ?? 0) : x)) }));
    if (n == null) { const vals = [...new Set(now.values())]; L.notify(`${chName(i)} parked${vals.length === 1 ? ` at ${vals[0]}` : ''} on ${lights(targets.length)} — that's what is sent now, whatever the cues say`); }
  };
  const unpark = (i: number | null) => {
    const ids = new Set(targets.map((x) => x.id));
    L.setShow((s) => ({ ...s, fixtures: s.fixtures.map((x) => (!ids.has(x.id) || !x.park ? x : i == null ? { ...x, park: undefined } : parkChannel(x, i, null))) }));
    L.notify(i == null ? `Unparked on ${lights(targets.length)} — the cues have those channels back` : `${chName(i)} unparked on ${lights(targets.length)} — the cues have it back`);
  };
  /** A channel's home value on the lights being controlled: `n`, or (null) back to Kinelight's standard home. */
  const setHome = (i: number, n: number | null) => {
    const ids = new Set(targets.map((x) => x.id));
    L.setShow((s) => ({ ...s, fixtures: s.fixtures.map((x) => {
      if (!ids.has(x.id)) return x;
      const home = [...(x.homeValues?.length === x.channels ? x.homeValues : Array(x.channels).fill(0))], homeSet = { ...(x.homeSet || {}) };
      if (n == null) { delete homeSet[i]; const blank = [...home]; blank[i] = 0; home[i] = standardHome(fixtureRoles(x), x.ranges, blank, x.channelNames)[i]; }
      else { homeSet[i] = n; home[i] = n; }
      return { ...x, homeValues: home, homeSet: Object.keys(homeSet).length ? homeSet : undefined };
    }) }));
    L.notify(n == null ? `${chName(i)} is back to its standard home on ${lights(targets.length)}` : `${chName(i)} now homes at ${n} on ${lights(targets.length)} — that's where it sits unless a cue or the programmer has it. Cues already recorded keep the value they were recorded with`);
  };
  const parkedHere = t.list.reduce((n, x) => n + parkedCount(x), 0), parkedLights = t.list.filter((x) => parkedCount(x) > 0).length;
  const parkedTargets = targets.some((x) => parkedCount(x) > 0);
  const pics = Object.keys(L.show.goboPics || {}).filter((k) => k.startsWith(`${f.manufacturer}|${f.model}|`)).length;
  return (
    <section className={'fiu-card' + (open ? ' open' : '')}>
      <header className="fiu-head">
        <button className="fiu-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</button>
        <span className="fiu-dot" style={{ background: f.color }} />
        <div className="fiu-title">
          <b>{t.list.length} × {f.model}</b>
          <small>{f.manufacturer} · {f.mode} · {f.channels} ch · {profile?.source || 'own profile'}</small>
          <small className="fiu-fids">Fixtures {fidList(t.list)}</small>
          {parkedHere > 0 && <small className="fiu-parked" title="Parked channels are always sent at their parked value, whatever the cues say. Open Channels to change or unpark them."><Lock size={11} />{(() => { const chans = new Set(t.list.flatMap((x) => Object.keys(x.park || {}).map(Number).filter((k) => !fines.has(k)))).size; return `${chans} channel${chans === 1 ? '' : 's'} parked on ${parkedLights === t.list.length ? (t.list.length === 1 ? 'it' : `all ${t.list.length}`) : `${parkedLights} of ${t.list.length}`}`; })()}</small>}
        </div>
        <div className="fiu-actions">
          <Button variant="outline" size="sm" onClick={() => setChanging(!changing)} title="Use a different profile or mode for these lights"><Search size={13} />Profile</Button>
          <Button variant="outline" size="sm" onClick={onUpdate} disabled={busy} title="Fetch this light’s gobo layout and pictures"><Images size={13} className={busy ? 'spin' : ''} />{busy ? 'Updating…' : 'Update gobos'}</Button>
          <Button variant={open ? 'accent' : 'outline'} size="sm" onClick={() => setOpen(!open)}><SlidersHorizontal size={13} />Channels</Button>
        </div>
      </header>
      {result && <p className="fiu-result">{result.pics ? `${result.pics} picture${result.pics === 1 ? '' : 's'}` : 'No pictures online'}{result.qlcName ? ` · QLC+: ${result.qlcName}` : ''}{result.how === 'ofl' ? ' · layout from the Open Fixture Library' : result.oflName ? ` · OFL: ${result.oflName}` : ''}{!result.pics ? ' — right-click a gobo to use your own picture' : ''}</p>}
      {changing && <ProfilePicker t={t} onDone={() => setChanging(false)} />}
      {(goboNames.length > 0 || prismNames.length > 0) && <div className="fiu-gobos">
        <WheelChannels fixtures={targets} names={goboNames} gobo />
        <WheelChannels fixtures={targets} names={prismNames} />
        {pics > 0 && <span className="fiu-pics">{pics} gobo picture{pics === 1 ? '' : 's'}</span>}
      </div>}
      {open && <div className="fiu-body">
        <div className="fiu-targets">
          <span>Control</span>
          <button className={only == null ? 'active' : ''} onClick={() => setOnly(null)}>All {t.list.length}</button>
          {t.list.length > 1 && [...t.list].sort((a, b) => a.fid - b.fid).slice(0, 48).map((x) => <button key={x.id} className={only === x.id ? 'active' : ''} onClick={() => setOnly(x.id)} onDoubleClick={() => L.openFixture(x.id)} title={`${x.fid} · ${x.name} — double-click to open`}>{x.fid}</button>)}
        </div>
        <div className="fiu-chans">
          {f.channelNames.map((name, i) => {
            // Parked on every light being controlled: the fader and the box set the parked value. Otherwise they go to the programmer.
            const nParked = targets.filter((x) => x.park?.[i] != null).length, all = nParked > 0 && nParked === targets.length;
            const shown = all ? targets[0].park![i] : values[i] ?? 0;
            const change = (n: number) => (all ? park(i, n) : set(i, n));
            const t0 = targets[0] || f, home = t0.homeValues?.[i] ?? 0, mine = t0.homeSet?.[i] != null;
            return (
              <div key={i} className={'fiu-chan' + (all ? ' parked' : nParked ? ' part-parked' : '')}>
                <span className="mono">{i + 1}</span>
                <span className="fiu-cname"><b>{name || `Channel ${i + 1}`}</b><small>{roleLabel[roles[i]] || roles[i]} · home {home}{mine ? ' (yours)' : ''}{all ? ' · parked' : nParked ? ` · parked on ${nParked} of ${targets.length}` : ''}</small></span>
                <input type="range" min={0} max={255} value={shown} onChange={(e) => change(Number(e.target.value))} aria-label={name} />
                <input type="number" min={0} max={255} value={shown} onChange={(e) => change(Math.max(0, Math.min(255, Number(e.target.value) || 0)))} aria-label={`${name} value`} />
                {fines.has(i) ? <span className="fiu-park-na" title="Goes with the channel before it — park that one">—</span>
                  : all ? <button className="fiu-park on" onClick={() => unpark(i)} title={`Parked at ${shown}: always sent, whatever the cues say. Move the fader to change it; click to unpark.`} aria-pressed="true"><Lock size={12} />Parked</button>
                  : <button className="fiu-park" onClick={() => park(i)} title={nParked ? `Parked on ${nParked} of ${targets.length} — click to park the rest where they are now` : 'Park it where it is now: that value is always sent, whatever the cues, effects, masters or blackout say'} aria-pressed="false"><LockOpen size={12} />Park</button>}
                {shown !== home ? <button className="fiu-home" onClick={() => setHome(i, shown)} title={`Home is ${home}. Click to make ${shown} this channel's home value on ${only == null ? `all ${lights(t.list.length)}` : 'this light'} — where it sits unless a cue or the programmer has it.`}><House size={12} />Set home</button>
                  : mine ? <button className="fiu-home on" onClick={() => setHome(i, null)} title={`You set this home value (${home}). Click to go back to Kinelight's standard home.`}><House size={12} />Reset</button>
                  : <span className="fiu-home at" title={`At its home value (${home}). Move the fader, then Set home to change it.`}><House size={12} />Home</span>}
              </div>
            );
          })}
        </div>
        {wheelNames.length > 0 && <div className="fiu-wheels"><WheelChannels fixtures={targets} names={wheelNames} /></div>}
        <p className="muted-note">Changes here go into the programmer, like anywhere else — record them, or Clear to let the cues back. <b>Park</b> holds a channel where it is: a parked channel is always sent at its parked value — cues, effects, the masters and blackout don&rsquo;t touch it — and it&rsquo;s saved with the show. Recording a cue still records what the cue itself has, not the parked value. <b>Set home</b> makes the fader&rsquo;s value the channel&rsquo;s home: where it sits when no cue or programmer value has it.{parkedTargets && <> <button className="link-btn" onClick={() => unpark(null)}>Unpark {only == null ? `all ${lights(t.list.length)}` : 'this light'}</button></>}</p>
      </div>}
    </section>
  );
}

function ProfilePicker({ t, onDone }: { t: Type; onDone: () => void }) {
  const L = useLumen();
  const [q, setQ] = useState(t.f.model);
  const cur = L.allProfiles.find((p) => p.manufacturer === t.f.manufacturer && p.name === t.f.model) || null;
  const [pick, setPick] = useState<{ p: Profile; mode: number } | null>(cur ? { p: cur, mode: Math.max(0, cur.modes.findIndex((m) => m.name === t.f.mode)) } : null);
  const results = useMemo(() => {
    const w = words(q); if (!w.length) return [];
    return L.allProfiles.filter((p) => p.modes.length).map((p) => { const hay = norm(`${p.manufacturer} ${p.name}`); return [p, w.every((x) => hay.includes(x))] as const; })
      .filter(([, ok]) => ok).map(([p]) => p).sort((a, b) => a.name.length - b.name.length).slice(0, 14);
  }, [q, L.allProfiles]);
  const n = pick ? modeChs(pick.p, pick.mode) : 0;
  const apply = () => {
    if (!pick) return;
    const ids = new Set(t.list.map((x) => x.id));
    L.setShow((s) => ({ ...s, fixtures: s.fixtures.map((f) => {
      if (!ids.has(f.id)) return f;
      const nf = fixtureFromProfile(pick.p, pick.mode, { id: f.id, fid: f.fid, universe: f.universe, address: f.address, name: f.name });
      const { model, manufacturer, mode, channels, channelNames, homeValues, homeV, roles, kind, color, ranges, rangesV, panRange, tiltRange, beam, weight } = nf;
      // Number, name, address, stage position, groups and flips stay; per-channel corrections and parked channels only when the layout is the same.
      return { ...f, model, manufacturer, mode, channels, channelNames, homeValues: channels === f.channels ? withHomeSet(f, homeValues || []) : homeValues, homeV, roles, kind, color, ranges, rangesV, panRange, tiltRange, beam, ...(weight ? { weight } : {}), out: channels === f.channels ? f.out : undefined, park: channels === f.channels ? f.park : undefined, homeSet: channels === f.channels ? f.homeSet : undefined };
    }) }));
    // Their programmer values belong to the old layout.
    L.setProg((p) => { const levels = { ...p.levels }; for (const id of ids) delete levels[id]; return { ...p, levels }; });
    L.notify(`${t.list.length} light${t.list.length === 1 ? '' : 's'} now use ${pick.p.manufacturer} ${pick.p.name} · ${pick.p.modes[pick.mode].name}${n !== t.f.channels ? ` (${n} channels, was ${t.f.channels} — check the addresses in Patch)` : ''}`);
    onDone();
  };
  return (
    <div className="fiu-picker">
      <label className="fiu-search"><Search size={13} /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the library" /></label>
      <div className="fiu-results">
        {results.map((p) => <button key={p.manufacturer + p.fixtureKey + p.source} className={pick?.p === p ? 'active' : ''} onClick={() => setPick({ p, mode: bestMode(t.f, p) })}>{p.manufacturer} {p.name}<small>{p.source || ''} · {p.modes.length} mode{p.modes.length > 1 ? 's' : ''}</small></button>)}
        {!results.length && <span className="muted-note">No match — try fewer words</span>}
      </div>
      {pick && <div className="fiu-pick">
        <b>{pick.p.manufacturer} {pick.p.name}</b>
        <select value={pick.mode} onChange={(e) => setPick({ ...pick, mode: Number(e.target.value) })} aria-label="Mode">
          {pick.p.modes.map((m, i) => <option key={m.name + i} value={i}>{m.name} · {modeChs(pick.p, i)} ch</option>)}
        </select>
        {n !== t.f.channels && <span className="fl-warn"><TriangleAlert size={13} />{n} ch, not {t.f.channels} — the lights must be set to this mode, and check addresses</span>}
        <Button size="sm" onClick={apply}>Use for {t.list.length} light{t.list.length === 1 ? '' : 's'}</Button>
        <Button size="sm" variant="ghost" onClick={onDone}>Cancel</Button>
      </div>}
    </div>
  );
}
