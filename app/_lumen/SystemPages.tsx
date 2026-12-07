'use client';
import Locked from './Locked';
import { ChevronDown, EthernetPort, FilePlus2, FileText, Gamepad2, MonitorPlay, Palette, Pause, Play, RotateCcw, Smartphone, TrendingDown, Volume2 } from 'lucide-react';
import { canZoom, currentZoom, setZoom, ZOOMS } from './zoom';
import { useEffect, useRef, useState } from 'react';
import AudioSettingsCard from './AudioSettings';
import { defaultFadeKinds, fadeKindInfo, fadeKindsOf, type FadeKind, type FadeKinds } from './fadeKinds';
import SpotifySettings from './SpotifySettings';
import OutputSetup from './OutputSetup';
import { PhoneRemoteCard } from './RemoteSettings';
import AppAudioCard from './AppAudioCard';
import OutputsCard from './OutputsCard';
import { accents, look } from './look';
import { useSyncExternalStore as useLookStore } from 'react';
import { PreShowButton } from './PreShowCheck';
import { useLumen } from './context';
import { demoShow, emptyShow } from './store';
import { parseShowFile } from './showFile';
import { hasPermissionsSetup, openPermissions } from './PermissionsSetup';
import { Button, PageHead } from './ui';
import { inkFor, RO_DEFAULT, RO_NAMES, roColor, type RoKind } from './runningOrder';

type Sample = { t: number; ping: number | null; bridgeFrames: number; sent: number; errors: number; ms: number; active: number };

/** Live view of what Kinelight is sending: refreshes every second (DMX values ten times a second). */
export function NetworkPage() {
  const L = useLumen();
  const { status, networkForm: nf } = L;
  const [samples, setSamples] = useState<Sample[]>([]);
  const [frames, setFrames] = useState<[number, Uint8Array][]>([]);
  const [paused, setPaused] = useState(false);
  const statusRef = useRef(status);
  useEffect(() => { statusRef.current = status; });

  useEffect(() => {
    if (paused) return;
    const poll = setInterval(() => {
      L.refreshStatus();
      const st = statusRef.current, e = L.engine.stats;
      const active = [...L.engine.compute().values()].reduce((n, f) => n + f.reduce((m, v) => m + (v ? 1 : 0), 0), 0);
      setSamples((list) => [...list, { t: Date.now(), ping: st?.latency.ms ?? null, bridgeFrames: st?.framesSent || 0, sent: e.sent, errors: e.errors, ms: e.lastMs, active }].slice(-60));
    }, 1000);
    const dmx = setInterval(() => setFrames([...L.engine.compute().entries()].sort((a, b) => a[0] - b[0]).map(([u, f]) => [u, f.slice()])), 125);
    return () => { clearInterval(poll); clearInterval(dmx); };
  }, [paused, L]);

  const rate = (k: 'sent' | 'bridgeFrames' | 'errors') => samples.map((s, i) => (i ? Math.max(0, (s[k] - samples[i - 1][k]) / ((s.t - samples[i - 1].t) / 1000)) : 0));
  const sendRate = rate('sent'), bridgeRate = rate('bridgeFrames'), errRate = rate('errors');
  const last = samples.at(-1);
  const proto = nf.protocol === 'sacn' ? 'sACN' : 'Art-Net';
  return (
    <div className="page">
      <PageHead eyebrow="OUTPUT" title="Art-Net & sACN" text="Which nodes get which universes, and a live view of what's going out.">
        <PreShowButton />
        <Button variant="outline" onClick={() => setPaused(!paused)}>{paused ? <><Play size={15} />Resume monitor</> : <><Pause size={15} />Pause monitor</>}</Button>
      </PageHead>
      <OutputSetup />
      <div className="network-grid live">
        <Metric label="BRIDGE" value={status ? 'Online' : 'Offline'} note={status ? `${(status.settings.nodes || []).filter((n) => n.enabled !== false).length || 1} node${((status.settings.nodes || []).filter((n) => n.enabled !== false).length || 1) === 1 ? '' : 's'}` : 'Restart Kinelight'} good={!!status} />
        <Metric label="PING" value={last?.ping != null ? `${last.ping.toFixed(1)} ms` : 'No reply'} note={status?.latency.reachable ? 'destination answering' : 'destination not answering'} good={!!status?.latency.reachable} />
        <Metric label="LUMEN → BRIDGE" value={`${Math.round(sendRate.at(-1) || 0)} /s`} note={`${last ? last.ms.toFixed(1) : '–'} ms per frame · ${L.engine.stats.sent.toLocaleString()} sent`} good={(sendRate.at(-1) || 0) > 0 || L.outputOnline} />
        <Metric label="ON THE NETWORK" value={`${Math.round(bridgeRate.at(-1) || 0)} /s`} note={`${(status?.framesSent || 0).toLocaleString()} ${proto} packets`} good={(bridgeRate.at(-1) || 0) > 0} />
        <Metric label="ACTIVE CHANNELS" value={String(last?.active ?? 0)} note={`${frames.length} universe${frames.length === 1 ? '' : 's'} · ${nf.fps} fps target`} good={(last?.active ?? 0) > 0} />
        <Metric label="ERRORS" value={String(L.engine.stats.errors)} note={(errRate.at(-1) || 0) > 0 ? 'failing now — is the bridge running?' : 'none in the last second'} good={!(errRate.at(-1) || 0)} />
      </div>
      <div className="chart-grid three">
        <HistoryChart title="Ping" suffix="ms" values={samples.map((s) => s.ping)} />
        <HistoryChart title="Frames to the bridge" suffix="/s" values={sendRate} />
        <HistoryChart title="Packets on the network" suffix="/s" values={bridgeRate} />
      </div>
      <section className="panel dmx-monitor">
        <div className="dmx-monitor-head"><div><h2>Live DMX</h2><p>Exactly what Kinelight is outputting right now (10× a second), by output universe. Hover a cell for its channel and fixture.</p></div><span className="badge">{proto}</span></div>
        {frames.length ? frames.map(([u, values]) => (
          <div className="dmx-universe" key={u}>
            <div><strong>{nf.protocol === 'sacn' ? `sACN ${u + 1}` : `Art-Net ${u}`}</strong><span>{values.reduce((n, v) => n + (v ? 1 : 0), 0)} active channels</span></div>
            <div className="dmx-grid">{Array.from(values, (value, i) => <i key={i} className={value ? 'active' : ''} style={value ? { opacity: Math.max(0.3, value / 255) } : undefined} title={`CH ${i + 1}: ${value}${owner(L.show, u, i + 1)}`}><b>{value}</b></i>)}</div>
          </div>
        )) : <div className="empty-state"><strong>No universes enabled</strong><p>Add a universe on the Patch screen.</p></div>}
      </section>
      <section className="panel network-panel"><h2>Mac network interfaces</h2>
        {status?.interfaces.map((i) => <div className="interface-row" key={i.name + i.address}><div className="stat-icon"><EthernetPort size={18} /></div><div><strong>{i.name}</strong><span>{i.address}</span></div><code>{i.netmask}</code></div>) || <p className="muted-note">The Kinelight bridge is not running — restart Kinelight.</p>}
      </section>
    </div>
  );
}

function owner(show: ReturnType<typeof useLumen>['show'], output: number, ch: number) {
  const uni = show.universes.filter((u) => u.output === output).map((u) => u.id);
  const f = show.fixtures.find((x) => uni.includes(x.universe) && ch >= x.address && ch < x.address + x.channels);
  return f ? ` · ${f.fid} ${f.name} — ${f.channelNames[ch - f.address] || ''}` : '';
}

function Metric({ label, value, note, good }: { label: string; value: string; note: string; good: boolean }) {
  return <div className="metric-card"><span>{label}</span><strong>{value}</strong><small>{note}</small><i className={good ? 'good' : 'bad'} /></div>;
}
function HistoryChart({ title, suffix, values }: { title: string; suffix: string; values: (number | null)[] }) {
  const clean = values.map((v) => v || 0), max = Math.max(1, ...clean);
  const n = 60;
  return <section className="history-chart"><div><strong>{title}</strong><span>{Math.round((clean.at(-1) || 0) * 10) / 10} {suffix}</span></div><div className="bars">{Array.from({ length: n }, (_, i) => { const v = clean[clean.length - n + i] || 0; return <i key={i} style={{ height: `${Math.max(3, (v / max) * 100)}%` }} />; })}</div><small>Last {Math.min(n, values.length)} seconds</small></section>;
}

/** One line until it's opened (which ones are open is remembered). */
function Acc({ id, title, icon: Icon, summary, children, open, toggle }: { id: string; title: string; icon: typeof Palette; summary?: string; children: React.ReactNode; open: boolean; toggle: (id: string) => void }) {
  return <section className={'acc' + (open ? ' open' : '')}>
    <button type="button" className="acc-head" onClick={() => toggle(id)} aria-expanded={open}>
      <Icon size={16} /><b>{title}</b>{summary && <span>{summary}</span>}<ChevronDown size={15} className="acc-chev" />
    </button>
    {open && <div className="acc-body">{children}</div>}
  </section>;
}
const ACC_KEY = 'kinelight-settings-open';

export function SettingsPage() {
  const L = useLumen();
  const { show, setShow } = L;
  const [open, setOpen] = useState<string[]>(() => { try { const v = JSON.parse(localStorage.getItem(ACC_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } });
  const toggle = (id: string) => setOpen((o) => { const n = o.includes(id) ? o.filter((x) => x !== id) : [...o, id]; try { localStorage.setItem(ACC_KEY, JSON.stringify(n)); } catch { /* not kept */ } return n; });
  const acc = (id: string, title: string, icon: typeof Palette, summary: string, body: React.ReactNode) => <Acc id={id} title={title} icon={icon} summary={summary} open={open.includes(id)} toggle={toggle}>{body}</Acc>;
  const showName = show.shows.find((s) => s.id === show.activeShow)?.name || '';
  const [zoom, setZoomState] = useState(() => currentZoom());
  return (
    <div className="page settings-page">
      <PageHead eyebrow="SETTINGS" title="Settings" />
      <div className="acc-list">
        {acc('look', 'Appearance', Palette, `Zoom ${Math.round(zoom * 100)}%`, <>
          <div className="settings-section"><h2>Zoom</h2>
            {canZoom() ? <div className="zoom-row" role="group" aria-label="Zoom">
              {ZOOMS.map((z) => <button key={z} className={Math.abs(z - zoom) < 0.001 ? 'on' : ''} onClick={() => { setZoom(z); setZoomState(z); }}>{Math.round(z * 100)}%</button>)}
            </div> : <p className="muted-note">In a browser, use ⌘+ and ⌘− to zoom.</p>}
          </div>
          <AppearanceExtras />
          <div className="settings-section"><h2>Running order colours</h2>
            <div className="ro-colors">{(Object.keys(RO_DEFAULT) as RoKind[]).map((k) => <label key={k} className="ro-color">
              <input type="color" value={roColor(show, k)} onChange={(e) => setShow((s) => ({ ...s, roColors: { ...(s.roColors || {}), [k]: e.target.value } }))} />
              <span className="ro-color-pill" style={{ background: roColor(show, k), color: inkFor(roColor(show, k)) }}>{RO_NAMES[k]}</span>
            </label>)}
              {show.roColors && Object.keys(show.roColors).length > 0 && <Button size="sm" variant="ghost" onClick={() => setShow((s) => ({ ...s, roColors: undefined }))}><RotateCcw size={13} />Reset colours</Button>}
            </div></div>
        </>)}
        {acc('sound', 'Sound', Volume2, 'Output, inputs & tempo, mixer, Spotify', <>
          <OutputsCard part="sound" />
          <AppAudioCard />
          <AudioSettingsCard />
          <Locked feature="spotify" inline><SpotifySettings /></Locked>
        </>)}
        {acc('video', 'Video', MonitorPlay, 'Screen output, video mapping', <>
          <OutputsCard part="screen" />
          <div className="settings-section"><h2>Video mapping</h2><p>Second screens, the video wall and lights coloured by the video.</p><div className="button-row"><Button variant="outline" onClick={() => L.go('videomap')}>Open Video mapping</Button></div></div>
        </>)}
        {acc('remote', 'Phone remote', Smartphone, L.networkForm.remoteEnabled === false ? 'Off' : 'On', <Locked feature="phone_remote" inline><PhoneRemoteCard /></Locked>)}
        {acc('fades', 'Default fades', TrendingDown, 'How fades move unless a cue says otherwise', <FadeKindsCard />)}
        {acc('ctl', 'Controllers & output', Gamepad2, 'MIDI, Stream Deck, OSC, Art-Net / sACN', <div className="settings-section">
          <div className="button-row">
            <Button variant="outline" onClick={() => L.go('midi')}>MIDI &amp; controllers</Button>
            <Button variant="outline" onClick={() => L.go('network')}>Output (Art-Net / sACN)</Button>
            <Button variant="ghost" onClick={() => L.go('start')}>Setup checklist</Button>
          </div>
        </div>)}
        {acc('show', 'Show', FileText, showName || 'Name, permissions, demo shows', <>
          <div className="settings-section">
            <div className="field-grid two">
              <label>Show name<input value={showName} onChange={(e) => setShow((s) => ({ ...s, shows: s.shows.map((x) => (x.id === s.activeShow ? { ...x, name: e.target.value } : x)) }))} /></label>
            </div>
            <div className="button-row"><Button variant="outline" onClick={() => L.go('disk')}>Open Disk</Button>{hasPermissionsSetup() && <Button variant="outline" onClick={openPermissions}>Mac permissions…</Button>}<Button variant="ghost" onClick={() => L.go('account')}>Account</Button></div>
          </div>
          <DemoShows confirm={confirmReset} />
          <div className="settings-section"><h2>Start over</h2><p>Download a backup first — these replace the current show.</p>
            <div className="button-row">
              <Button variant="outline" onClick={() => { if (confirmReset('an empty show')) { setShow(() => emptyShow()); L.setProg(() => ({ levels: {}, vdim: {} })); L.notify('Started an empty show'); } }}><FilePlus2 size={15} />Empty show</Button>
              <Button variant="outline" onClick={() => { if (confirmReset('the demo rig')) { setShow(() => demoShow()); L.setProg(() => ({ levels: {}, vdim: {} })); L.notify('Demo rig loaded'); } }}><RotateCcw size={15} />Load demo rig</Button>
            </div>
          </div>
        </>)}
      </div>
    </div>
  );
}

function confirmReset(what: string) {
  return window.confirm(`Replace the current show with ${what}? Download a backup first if you want to keep it.`);
}

/** Background (pure black / charcoal) and the accent colour. */
function AppearanceExtras() {
  useLookStore(look.subscribe, () => look.version, () => 0);
  const l = look.look;
  return (
    <div className="settings-section"><h2>Colours</h2>
      {<div className="protocol-cards">
        <button className={l.bg === 'black' ? 'active' : ''} onClick={() => look.set({ bg: 'black' })}><strong>Black</strong><span>Pure black — best in the dark</span></button>
        <button className={l.bg === 'charcoal' ? 'active' : ''} onClick={() => look.set({ bg: 'charcoal' })}><strong>Charcoal</strong><span>The original dark grey</span></button>
      </div>}
      <div className="accent-row">
        {accents.map(([c, n]) => <button key={c} className={'accent-swatch' + (l.accent.toLowerCase() === c ? ' on' : '')} style={{ background: c }} onClick={() => look.set({ accent: c })} title={n} aria-label={n} />)}
        <label className="accent-custom" title="Any colour"><input type="color" value={/^#[0-9a-f]{6}$/i.test(l.accent) ? l.accent : '#ffffff'} onChange={(e) => look.set({ accent: e.target.value })} /><span>Custom</span></label>
      </div>
    </div>
  );
}

/** Settings → Fades: which kinds of channel move through a cue's fade and which jump. */
function FadeKindsCard() {
  const L = useLumen();
  const kinds = fadeKindsOf(L.show.fadeKinds);
  const setKinds = (k: FadeKinds) => L.setShow((s) => ({ ...s, fadeKinds: k }));
  const flip = (k: FadeKind) => setKinds({ ...kinds, [k]: !kinds[k] });
  return (
    <section className="settings-card">
      <div className="settings-section"><h2>Fades</h2>
        <p>Dimmers, colour mixing, pan and tilt, zoom, focus, iris and frost always fade with the cue. Choose what else fades — anything switched off jumps to its new value as the fade starts. Saved with the show; takes effect on the next cue.</p>
        <div className="fade-kinds">
          {fadeKindInfo.map((k) => <label className="fade-kind" key={k.kind}><input type="checkbox" checked={kinds[k.kind]} onChange={() => flip(k.kind)} /><span><b>{k.label}</b><small>{k.note}</small></span></label>)}
        </div>
        <div className="button-row"><Button variant="ghost" size="sm" onClick={() => setKinds({ ...defaultFadeKinds })}>Back to the usual</Button></div>
      </div>
    </section>
  );
}

/**
 * Settings › Demo shows: the show files that come with Kinelight (everything in the app's `demos` folder — in this
 * project, `public/demos`, listed in `demos.json` by the build command). Opening one replaces the current show.
 */
type DemoEntry = { name: string; file: string; description?: string; lights?: number; buskPresets?: number };
function DemoShows({ confirm }: { confirm: (what: string) => boolean }) {
  const L = useLumen();
  const [list, setList] = useState<DemoEntry[]>([]);
  const [busy, setBusy] = useState('');
  useEffect(() => { fetch('demos/demos.json').then((r) => (r.ok ? r.json() : [])).then((v) => { if (Array.isArray(v)) setList(v); }).catch(() => {}); }, []);
  if (!list.length) return null;
  const open = async (d: DemoEntry) => {
    if (!confirm(`the ${d.name} demo show`)) return;
    setBusy(d.file);
    try {
      const r = await fetch(`demos/${encodeURIComponent(d.file)}`); if (!r.ok) throw new Error(String(r.status));
      const f = parseShowFile(await r.text(), d.file);
      L.setShow(() => f.show); L.setProg(() => ({ levels: {}, vdim: {} })); L.notify(`${d.name} loaded`);
    } catch { L.notify(`Couldn’t open ${d.name}`); }
    setBusy('');
  };
  return (
    <div className="settings-section"><h2>Demo shows</h2><p>Ready-made shows that come with Kinelight. Download a backup first — opening one replaces the current show.</p>
      <div className="button-row">{list.map((d) => <Button key={d.file} variant="outline" disabled={!!busy} title={[d.description, d.lights ? `${d.lights} lights` : '', d.buskPresets ? `${d.buskPresets} busk presets` : ''].filter(Boolean).join(' · ')} onClick={() => void open(d)}>{busy === d.file ? 'Opening…' : d.name}</Button>)}</div>
    </div>
  );
}
