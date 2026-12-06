'use client';
/**
 * Network monitor: every way Kinelight sends data out, live — Art-Net and sACN to each node, each universe, OSC in and
 * out, the phone remote, MIDI, and the cloud backup. Polls the bridge's /monitor once a second.
 */
import { PeerCard, usePeerStatus } from './peerLink';
import Locked from './Locked';
import { AddressStrip, NetMap } from './NetMap';
import { Activity, Cloud, Cpu, Gamepad2, Pause, Play, Radar, Radio, Router, Smartphone, TriangleAlert, Wifi } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLumen } from './context';
import { midi } from './midi';
import { Button, PageHead } from './ui';

type Lvl = 'ok' | 'warn' | 'bad' | 'off';
type MonNode = { id: string; name: string; protocol: 'artnet' | 'sacn'; send: string; ip: string; enabled: boolean; all: boolean; universes: number[]; dest: string[]; packets: number; bytes: number; pps: number; errors: number; lastError: string; lastAgoMs: number | null };
type MonUni = { universe: number; routedTo: string[]; pps: number; packets: number; lastAgoMs: number | null; live: number; level: number };
type LogLine = { at: number; agoMs: number; dir: 'in' | 'out'; via: 'phone' | 'osc'; from: string; text: string };
type Mon = {
  at: number; uptimeS: number; framesSent: number; lastSentAt: string | null;
  controller: { id: string; ageMs: number } | null;
  dmx: { enabled: boolean; fps: number; interfaceIp: string; sourceName: string; artSync: boolean; nodes: MonNode[]; universes: MonUni[]; extra: { sync: number; discovery: number; polls: number; syncAgoMs: number | null; discoveryAgoMs: number | null; pollAgoMs: number | null } };
  pings: Record<string, { reachable: boolean; ms: number | null } | null>;
  discovered: { ip: string; shortName: string; longName: string; outputs: number[]; mac: string; bindIndex: number; sacn: boolean }[];
  others: { protocol: string; ip: string; name: string; universe: number; priority: number | null }[];
  sacnSources: { ip: string; name: string; universes: number[] }[];
  remote: { phoneEnabled: boolean; pin: boolean; phones: { ip: string; device: string; on?: string; agoMs: number; commands: number; lastCmd: string; pinWrong: boolean }[]; osc: { listening: boolean; port: number; outHost: string; outPort: number; in: number; inUsed: number; out: number; lastIn: { address: string; args: unknown[]; from: string; agoMs: number; used: boolean } | null; lastOut: { address: string; args: unknown[]; agoMs: number } | null }; phoneCmds: number; stateAgoMs: number | null; log: LogLine[] };
  backup: { local: { agoMs: number; file: string } | null; cloudDir: string; cloudEnabled: boolean; cloud: { at: string; ok: boolean; error?: string; path: string } | null };
  interfaces: { name: string; address: string; netmask: string }[];
};

const ago = (ms: number | null | undefined) => (ms == null ? 'never' : ms < 1500 ? 'now' : ms < 60000 ? `${Math.round(ms / 1000)} s ago` : ms < 3600000 ? `${Math.round(ms / 60000)} min ago` : `${Math.round(ms / 3600000)} h ago`);
const bytes = (n: number) => (n > 1e9 ? `${(n / 1e9).toFixed(2)} GB` : n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n > 1e3 ? `${Math.round(n / 1e3)} kB` : `${n} B`);
const uniName = (proto: string, u: number) => (proto === 'sacn' ? `sACN ${u + 1}` : `Art-Net ${u}`);
const N = 60;

function Spark({ values, lvl }: { values: number[]; lvl: Lvl }) {
  const max = Math.max(1, ...values);
  const pts = Array.from({ length: N }, (_, i) => { const v = values[values.length - N + i] ?? 0; return `${(i / (N - 1)) * 100},${28 - (v / max) * 26}`; }).join(' ');
  return <svg className={'nm-spark ' + lvl} viewBox="0 0 100 30" preserveAspectRatio="none"><polyline points={pts} /></svg>;
}
const Dot = ({ lvl }: { lvl: Lvl }) => <i className={'nm-dot ' + lvl} />;

export default function NetworkMonitor() {
  const L = useLumen();
  const [mon, setMon] = useState<Mon | null>(null);
  const [offline, setOffline] = useState(false);
  const [paused, setPaused] = useState(false);
  const [finding, setFinding] = useState(false);
  const hist = useRef<Record<string, number[]>>({});
  const lastSent = useRef({ n: L.engine.stats.sent, u: L.engine.stats.unchanged, t: performance.now(), rate: 0, changed: 0 });
  useSyncExternalStore(midi.subscribe, () => midi.version, () => 0);

  useEffect(() => {
    if (paused) return;
    let stop = false;
    const tick = async () => {
      try {
        const r = await fetch(`${L.bridgeBase()}/monitor`, { cache: 'no-store' });
        if (!r.ok) throw new Error(String(r.status));
        const m = (await r.json()) as Mon;
        if (stop) return;
        const push = (k: string, v: number) => { const a = (hist.current[k] ||= []); a.push(v); if (a.length > N) a.shift(); };
        m.dmx.nodes.forEach((n) => push('node:' + n.id, n.pps));
        m.dmx.universes.forEach((u) => push('uni:' + u.universe, u.pps));
        push('total', m.dmx.nodes.reduce((s, n) => s + n.pps, 0));
        const now = performance.now(), ls = lastSent.current, sent = L.engine.stats.sent, same = L.engine.stats.unchanged, dt = (now - ls.t) / 1000;
        ls.changed = Math.max(0, (sent - ls.n) / dt); ls.rate = Math.max(0, (sent - ls.n + same - ls.u) / dt); ls.n = sent; ls.u = same; ls.t = now;
        push('lumen', ls.rate);
        setMon(m); setOffline(false);
      } catch { if (!stop) setOffline(true); }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => { stop = true; clearInterval(id); };
  }, [paused, L]);

  const find = async () => {
    setFinding(true);
    try { await fetch(`${L.bridgeBase()}/discover`, { method: 'POST' }); L.refreshStatus(); } catch { L.notify('The bridge is not running'); }
    setFinding(false);
  };

  const h = (k: string) => hist.current[k] || [];
  const proto = (p: string) => (p === 'sacn' ? 'sACN' : 'Art-Net');
  const nodes = mon?.dmx.nodes || [];
  const total = nodes.reduce((s, n) => s + n.pps, 0);
  const mine = mon?.controller?.id === L.engine.clientId;
  const lumenRate = lastSent.current.rate;

  // ---- what each route looks like at a glance ----
  const nodeLvl = (n: MonNode): Lvl => {
    if (!n.enabled) return 'off';
    if (n.errors && n.lastError) return 'bad';
    const p = mon?.pings[n.id];
    if (!n.universes.length) return 'warn';
    if (n.pps === 0) return mon?.dmx.enabled ? 'bad' : 'off';
    if (p && !p.reachable) return 'warn';
    return 'ok';
  };
  const unrouted = (mon?.dmx.universes || []).filter((u) => !u.routedTo.length);
  const dmxLvl: Lvl = !mon ? 'off' : !mon.dmx.enabled ? 'off' : nodes.some((n) => nodeLvl(n) === 'bad') ? 'bad' : unrouted.length || nodes.some((n) => nodeLvl(n) === 'warn') || mon.others.length ? 'warn' : total > 0 ? 'ok' : 'bad';
  const osc = mon?.remote.osc;
  const oscLvl: Lvl = !osc ? 'off' : !osc.listening && !osc.outHost ? 'off' : (osc.lastIn && osc.lastIn.agoMs < 10000) || (osc.lastOut && osc.lastOut.agoMs < 10000) ? 'ok' : 'warn';
  const phones = mon?.remote.phones || [];
  const phoneLvl: Lvl = !mon ? 'off' : !mon.remote.phoneEnabled ? 'off' : phones.some((p) => p.agoMs < 5000 && !p.pinWrong) ? 'ok' : phones.some((p) => p.pinWrong) ? 'warn' : 'off';
  const cloud = mon?.backup;
  const cloudLvl: Lvl = !cloud ? 'off' : !cloud.cloudEnabled ? (cloud.local ? 'warn' : 'off') : cloud.cloud && !cloud.cloud.ok ? 'bad' : cloud.cloud ? 'ok' : 'warn';
  const midiLvl: Lvl = !midi.enabled ? 'off' : midi.devices.length ? 'ok' : 'warn';
  const winLvl: Lvl = L.engine.blocked ? 'bad' : lumenRate > 0 || L.outputOnline ? 'ok' : 'warn';

  const warnings: string[] = [];
  if (offline) warnings.push('The Kinelight bridge is not answering — nothing is reaching the lights. Restart Kinelight on the Mac.');
  if (L.engine.blocked) warnings.push('Another Kinelight window is driving the lights — this window is not sending.');
  if (mon && !mon.dmx.enabled) warnings.push('Output is switched off on the Output screen.');
  unrouted.forEach((u) => warnings.push(`${uniName(nodes[0]?.protocol || 'artnet', u.universe)} is in the show but no node gets it — those lights won't respond.`));
  mon?.others.forEach((o) => warnings.push(`Another console (${o.name || o.ip}, ${proto(o.protocol)}) is sending ${uniName(o.protocol, o.universe)} too — that makes lights flash.`));
  nodes.filter((n) => n.enabled && n.lastError).forEach((n) => warnings.push(`${n.name}: sending fails (${n.lastError}).`));
  nodes.filter((n) => n.enabled && mon?.pings[n.id] && !mon.pings[n.id]!.reachable).forEach((n) => warnings.push(`${n.name} (${n.ip}) does not answer a ping.`));
  if (cloud?.cloud && !cloud.cloud.ok) warnings.push(`Cloud backup failed: ${cloud.cloud.error || 'unknown error'}.`);

  const peer = usePeerStatus();
  const remoteIp = (mon as (Mon & { remoteIp?: string }) | null)?.remoteIp || '';
  const setRemoteNet = async (ip: string) => { try { await fetch(`${L.bridgeBase()}/remote/network`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ip }) }); L.notify(ip ? `The remote is now only on ${ip}` : 'The remote is on every network'); } catch { L.notify('The bridge is not running'); } };
  const restartRemote = async () => { try { await fetch(`${L.bridgeBase()}/remote/restart`, { method: 'POST' }); L.notify('Remote restarted — iPads and phones reconnect by themselves'); } catch { L.notify('The bridge is not running'); } };
  const configured = new Set(nodes.map((n) => n.ip).filter(Boolean));
  const unknownNodes = (mon?.discovered || []).filter((d) => !configured.has(d.ip));

  return (
    <div className="page nm">
      <PageHead eyebrow="NETWORK" title="Network monitor" text="Everything Kinelight is sending out — and what's coming in — live, once a second.">
        <Button variant="outline" onClick={find} disabled={finding}><Radar size={15} />{finding ? 'Looking…' : 'Find nodes'}</Button>
        <Button variant="outline" onClick={() => setPaused(!paused)}>{paused ? <><Play size={15} />Resume</> : <><Pause size={15} />Pause</>}</Button>
        <Button variant="ghost" onClick={() => L.go('network')}>Output setup</Button>
      </PageHead>

      <AddressStrip cards={mon?.interfaces || []} lightsIp={mon?.dmx.interfaceIp || ''} remoteIp={remoteIp} peerIp={peer?.enabled ? peer.ip : undefined} />
      <NetMap nodes={nodes.map((n) => ({ id: n.id, name: n.name, ip: n.ip, lvl: nodeLvl(n), ms: mon?.pings[n.id]?.ms ?? null, pps: n.pps, reachable: mon?.pings[n.id] ? mon.pings[n.id]!.reachable : null, universes: n.universes.length }))}
        phones={phones.map((p) => ({ ip: p.ip, device: p.device, on: p.on || '', agoMs: p.agoMs, lastCmd: p.lastCmd }))}
        osc={osc ? { lvl: oscLvl, text: osc.lastIn ? `last message ${ago(osc.lastIn.agoMs)}` : 'listening' } : null}
        peer={peer} myIp={mon?.dmx.interfaceIp || mon?.interfaces[0]?.address || ''} sending={!!mon?.dmx.enabled && total > 0} onNode={(id) => { L.go('network'); L.notify(`Edit ${nodes.find((n) => n.id === id)?.name || 'the node'} on Output setup`); }} />

      {/* ---- the path, left to right ---- */}
      <section className="nm-flow">
        <div className={'nm-hop ' + winLvl}><Cpu size={18} /><div><span>THIS WINDOW</span><strong>{Math.round(lumenRate)} frames/s</strong><small>{Math.round(lastSent.current.changed)} changed/s · {L.engine.blocked ? 'blocked — another window is in control' : mon?.controller ? (mine ? 'in control of the lights' : 'another window is in control') : 'not sending yet'}</small></div><Dot lvl={winLvl} /></div>
        <b className="nm-arrow" />
        <div className={'nm-hop ' + (offline ? 'bad' : mon ? 'ok' : 'off')}><Router size={18} /><div><span>BRIDGE · PORT 8787</span><strong>{offline ? 'Not answering' : mon ? 'Running' : '…'}</strong><small>{mon ? `up ${Math.floor(mon.uptimeS / 3600)}h ${Math.floor((mon.uptimeS % 3600) / 60)}m · ${mon.dmx.interfaceIp || 'all network cards'}` : 'waiting'}</small></div><Dot lvl={offline ? 'bad' : mon ? 'ok' : 'off'} /></div>
        <b className="nm-arrow" />
        <div className="nm-outs">
          <a className={'nm-out ' + dmxLvl} href="#nm-nodes"><Wifi size={15} /><span>Art-Net / sACN</span><strong>{total.toLocaleString()} /s</strong><small>{nodes.filter((n) => n.enabled).length} node{nodes.filter((n) => n.enabled).length === 1 ? '' : 's'} · {mon?.dmx.universes.length || 0} universes</small><Dot lvl={dmxLvl} /></a>
          <a className={'nm-out ' + oscLvl} href="#nm-control"><Radio size={15} /><span>OSC</span><strong>{osc ? `${osc.in} in · ${osc.out} out` : '–'}</strong><small>{osc?.listening ? `listening :${osc.port}` : 'not listening'}{osc?.outHost ? ` · → ${osc.outHost}` : ''}</small><Dot lvl={oscLvl} /></a>
          <a className={'nm-out ' + phoneLvl} href="#nm-control"><Smartphone size={15} /><span>Phone remote</span><strong>{phones.filter((p) => p.agoMs < 5000).length} connected</strong><small>{mon ? (mon.remote.phoneEnabled ? `${mon.remote.phoneCmds} commands${mon.remote.pin ? ' · PIN on' : ''}` : 'switched off') : '–'}</small><Dot lvl={phoneLvl} /></a>
          <a className={'nm-out ' + midiLvl} href="#nm-control"><Gamepad2 size={15} /><span>MIDI</span><strong>{midi.enabled ? `${midi.devices.length} device${midi.devices.length === 1 ? '' : 's'}` : 'Off'}</strong><small>{midi.last || `${midi.maps.length} mapped`}</small><Dot lvl={midiLvl} /></a>
          <a className={'nm-out ' + cloudLvl} href="#nm-backup"><Cloud size={15} /><span>Backup</span><strong>{cloud?.local ? ago(cloud.local.agoMs) : 'none yet'}</strong><small>{cloud?.cloudEnabled ? (cloud.cloud?.ok ? 'cloud copy ok' : cloud.cloud ? 'cloud copy failed' : 'cloud waiting') : 'Mac only — no cloud'}</small><Dot lvl={cloudLvl} /></a>
        </div>
      </section>

      {warnings.length > 0 && <section className="nm-warn"><TriangleAlert size={16} /><ul>{warnings.map((w, i) => <li key={i}>{w}</li>)}</ul></section>}

      <Locked feature="backup" inline><PeerCard /></Locked>

      {/* ---- nodes ---- */}
      <section className="panel nm-section" id="nm-nodes">
        <div className="nm-head"><h2>Lighting nodes</h2><span>{mon?.dmx.fps || 40} fps target · {mon?.dmx.artSync ? 'ArtSync on' : 'ArtSync off'} · source “{mon?.dmx.sourceName || 'Kinelight'}”</span><Spark values={h('total')} lvl={dmxLvl} /></div>
        {nodes.length ? <div className="nm-table">
          <div className="nm-row head"><span /><span>Node</span><span>How</span><span>Universes</span><span>Packets / s</span><span>Ping</span><span>Sent</span><span>Last</span></div>
          {nodes.map((n) => { const lvl = nodeLvl(n), p = mon?.pings[n.id]; return (
            <div className={'nm-row ' + lvl} key={n.id} onContextMenu={(e) => L.openMenu(e, n.name, [{ label: 'Edit on the Output screen', run: () => L.go('network') }])}>
              <Dot lvl={lvl} />
              <span><strong>{n.name}</strong><small>{n.enabled ? (n.lastError ? n.lastError : n.universes.length ? 'sending' : 'no universes') : 'switched off'}</small></span>
              <span><em className={'nm-proto ' + n.protocol}>{proto(n.protocol)}</em><small>{n.send === 'unicast' ? n.ip || 'no IP' : n.send === 'multicast' ? 'multicast 239.255.x.x' : `broadcast ${n.dest[0] || ''}`}</small></span>
              <span className="nm-chips">{n.universes.length ? n.universes.map((u) => <i key={u}>{n.protocol === 'sacn' ? u + 1 : u}</i>) : <small>none</small>}</span>
              <span className="nm-rate"><strong>{n.pps}</strong><Spark values={h('node:' + n.id)} lvl={lvl} /></span>
              <span>{n.send !== 'unicast' ? <small>—</small> : p ? (p.reachable ? <strong>{p.ms != null ? `${p.ms.toFixed(1)} ms` : 'ok'}</strong> : <small className="bad">no reply</small>) : <small>…</small>}</span>
              <span><strong>{n.packets.toLocaleString()}</strong><small>{bytes(n.bytes)}{n.errors ? ` · ${n.errors} errors` : ''}</small></span>
              <span><small>{ago(n.lastAgoMs)}</small></span>
            </div>
          ); })}
        </div> : <p className="muted-note">No nodes set up yet — add one on the Output screen.</p>}
        {unknownNodes.length > 0 && <div className="nm-found"><strong>Found on the network but not set up</strong>{unknownNodes.map((d) => <div key={d.ip + d.bindIndex}><Dot lvl="off" /><span>{d.longName || d.shortName || 'Art-Net node'}</span><code>{d.ip}</code><small>outputs {d.outputs.join(', ') || '—'}{d.sacn ? ' · sACN' : ''}</small></div>)}</div>}
        {mon && <p className="nm-foot">Last node search {ago(mon.dmx.extra.pollAgoMs)} · ArtSync packets {mon.dmx.extra.sync.toLocaleString()} · sACN discovery {ago(mon.dmx.extra.discoveryAgoMs)}</p>}
      </section>

      {/* ---- universes ---- */}
      <section className="panel nm-section">
        <div className="nm-head"><h2>Universes</h2><span>Where each one goes, and how full it is</span></div>
        <div className="nm-unis">
          {(mon?.dmx.universes || []).map((u) => { const to = u.routedTo.map((id) => nodes.find((n) => n.id === id)); const lvl: Lvl = !u.routedTo.length ? 'warn' : u.pps > 0 ? 'ok' : 'bad'; const p = to[0]?.protocol || 'artnet'; return (
            <div className={'nm-uni ' + lvl} key={u.universe}>
              <div><strong>{uniName(p, u.universe)}</strong><Dot lvl={lvl} /></div>
              <small>{u.routedTo.length ? `→ ${to.map((n) => n?.name).join(', ')}` : 'not sent anywhere'}</small>
              <div className="nm-meter"><i style={{ width: `${Math.max(u.live ? 2 : 0, u.level)}%` }} /></div>
              <small>{u.live} of 512 channels up · {u.pps}/s</small>
              <Spark values={h('uni:' + u.universe)} lvl={lvl} />
            </div>
          ); })}
          {!mon?.dmx.universes.length && <p className="muted-note">No universes yet.</p>}
        </div>
      </section>

      {/* ---- control: OSC, phone, MIDI ---- */}
      <div className="nm-cols" id="nm-control">
        <section className="panel nm-section">
          <div className="nm-head"><h2><Radio size={15} /> OSC</h2><Dot lvl={oscLvl} /></div>
          <dl className="nm-kv">
            <dt>Listening</dt><dd>{osc?.listening ? <>UDP port <code>{osc.port}</code></> : 'off'}</dd>
            <dt>Received</dt><dd>{osc ? `${osc.in.toLocaleString()} (${osc.inUsed} used)` : '–'}</dd>
            <dt>Last in</dt><dd>{osc?.lastIn ? <><code>{osc.lastIn.address} {osc.lastIn.args.join(' ')}</code> <small>from {osc.lastIn.from} · {ago(osc.lastIn.agoMs)}</small></> : 'nothing yet'}</dd>
            <dt>Sending to</dt><dd>{osc?.outHost ? <code>{osc.outHost}:{osc.outPort}</code> : <small>not set — Settings › MIDI & OSC</small>}</dd>
            <dt>Sent</dt><dd>{osc ? osc.out.toLocaleString() : '–'}</dd>
            <dt>Last out</dt><dd>{osc?.lastOut ? <><code>{osc.lastOut.address} {osc.lastOut.args.join(' ')}</code> <small>{ago(osc.lastOut.agoMs)}</small></> : 'nothing yet'}</dd>
          </dl>
        </section>
        <section className="panel nm-section">
          <div className="nm-head"><h2><Smartphone size={15} /> Phone remote</h2><Dot lvl={phoneLvl} /></div>
          <div className="remote-net">
            <label>Offered on<select value={remoteIp} onChange={(e) => void setRemoteNet(e.target.value)}>
              <option value="">Every network</option>
              {(mon?.interfaces || []).map((i) => <option key={i.address} value={i.address}>{i.name} — {i.address}</option>)}
              {remoteIp && !(mon?.interfaces || []).some((i) => i.address === remoteIp) && <option value={remoteIp}>{remoteIp} (not connected)</option>}
            </select></label>
            <Button variant="outline" size="sm" onClick={() => void restartRemote()} title="Drops every iPad and phone; they reconnect by themselves. The lights and the show are not touched.">Restart remote</Button>
            <small>Open <code>http://{remoteIp || mon?.interfaces[0]?.address || 'this-mac'}:8787/ipad</code> on the iPad</small>
          </div>
          {mon && !mon.remote.phoneEnabled ? <p className="muted-note">Switched off in Settings › Phone remote.</p>
            : phones.length ? <div className="nm-list">{phones.map((p) => <div key={p.ip}><Dot lvl={p.pinWrong ? 'warn' : p.agoMs < 5000 ? 'ok' : 'off'} /><span><strong>{p.device}</strong><small>{p.ip} · {p.pinWrong ? 'wrong PIN' : p.agoMs < 5000 ? 'connected' : `seen ${ago(p.agoMs)}`}</small></span><span><strong>{p.commands}</strong><small>{p.lastCmd || 'no commands'}</small></span></div>)}</div>
            : <p className="muted-note">No phone has opened the remote yet. {mon?.interfaces[0] ? <>Open <code>http://{mon.interfaces[0].address}:8787/remote</code></> : null}</p>}
          <p className="nm-foot">Phone screen updated {ago(mon?.remote.stateAgoMs)}</p>
        </section>
        <section className="panel nm-section">
          <div className="nm-head"><h2><Gamepad2 size={15} /> MIDI</h2><Dot lvl={midiLvl} /></div>
          <dl className="nm-kv">
            <dt>Status</dt><dd>{midi.enabled ? 'on' : midi.supported ? 'off — switch on in Settings' : 'this browser has no MIDI'}</dd>
            <dt>Devices</dt><dd>{midi.devices.length ? midi.devices.join(', ') : 'none plugged in'}</dd>
            <dt>Mapped</dt><dd>{midi.maps.length} control{midi.maps.length === 1 ? '' : 's'}</dd>
            <dt>Last</dt><dd>{midi.last ? <code>{midi.last}</code> : 'nothing yet'}</dd>
          </dl>
        </section>
      </div>

      {/* ---- backup + other consoles ---- */}
      <div className="nm-cols two" id="nm-backup">
        <section className="panel nm-section">
          <div className="nm-head"><h2><Cloud size={15} /> Backups</h2><Dot lvl={cloudLvl} /></div>
          <dl className="nm-kv">
            <dt>On this Mac</dt><dd>{cloud?.local ? <>showcontrol/backups · {ago(cloud.local.agoMs)}</> : 'not yet this session'}</dd>
            <dt>Cloud folder</dt><dd>{cloud?.cloudDir ? <code>{cloud.cloudDir.replace(/^.*CloudStorage\//, '')}</code> : <small>none — Settings › Backups</small>}</dd>
            <dt>Last cloud copy</dt><dd>{cloud?.cloud ? <>{cloud.cloud.ok ? 'ok' : <span className="bad">failed — {cloud.cloud.error}</span>} · {ago(Date.now() - new Date(cloud.cloud.at).getTime())}</> : 'none yet'}</dd>
          </dl>
        </section>
        <section className="panel nm-section">
          <div className="nm-head"><h2><Activity size={15} /> Other sources on the network</h2><Dot lvl={mon?.others.length ? 'bad' : 'ok'} /></div>
          {mon?.others.length ? <div className="nm-list">{mon.others.map((o, i) => <div key={i}><Dot lvl="bad" /><span><strong>{o.name || o.ip}</strong><small>{o.ip} · {proto(o.protocol)}{o.priority != null ? ` · priority ${o.priority}` : ''}</small></span><span><strong>{uniName(o.protocol, o.universe)}</strong><small>same as Kinelight</small></span></div>)}</div>
            : <p className="muted-note">No other console is sending on Kinelight's universes.</p>}
          {(mon?.sacnSources.length || 0) > 0 && <p className="nm-foot">sACN sources seen: {mon!.sacnSources.map((s) => `${s.name || s.ip} (${s.universes.map((u) => u + 1).join(', ')})`).join(' · ')}</p>}
        </section>
      </div>

      {/* ---- log ---- */}
      <section className="panel nm-section">
        <div className="nm-head"><h2>Activity</h2><span>OSC and phone messages, newest first</span></div>
        {mon?.remote.log.length ? <div className="nm-log">{mon.remote.log.map((e, i) => <div key={e.at + ':' + i}><small>{ago(e.agoMs)}</small><em className={e.dir}>{e.dir === 'in' ? 'IN' : 'OUT'}</em><b>{e.via === 'osc' ? 'OSC' : 'Phone'}</b><code>{e.text}</code><small>{e.from}</small></div>)}</div>
          : <p className="muted-note">Nothing yet — press a button on the phone, or send OSC to port {osc?.port || 8000}.</p>}
      </section>

      <section className="panel nm-section">
        <div className="nm-head"><h2>Network cards on this Mac</h2></div>
        <div className="nm-list">{(mon?.interfaces || []).map((i) => <div key={i.name + i.address}><Dot lvl={mon?.dmx.interfaceIp ? (mon.dmx.interfaceIp === i.address ? 'ok' : 'off') : 'ok'} /><span><strong>{i.name}</strong><small>{i.address} / {i.netmask}</small></span><span><small>{mon?.dmx.interfaceIp === i.address ? 'sending lights here' : mon?.dmx.interfaceIp ? '' : 'used (all cards)'}</small></span></div>)}</div>
      </section>
    </div>
  );
}
