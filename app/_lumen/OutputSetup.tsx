'use client';
import { AlertTriangle, Check, GripVertical, Lock, Plus, Radar, Router, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLumen } from './context';
import type { DiscoveredNode, NetworkForm, OutputNode } from './types';
import { Button } from './ui';
import { useCan } from './Locked';

/** The nodes this Mac sends to, set up from the network form (old single-destination settings become one node). */
export function nodesFrom(nf: NetworkForm): OutputNode[] {
  if (nf.nodes?.length) return nf.nodes;
  const sacn = nf.protocol === 'sacn';
  return [{ id: 'node-1', name: 'Node 1', protocol: sacn ? 'sacn' : 'artnet', send: nf.autoTarget ? (sacn ? 'multicast' : 'broadcast') : 'unicast', ip: nf.targetIp || '', universes: [], all: true, enabled: true }];
}
/** How an output universe number is written for each protocol (Art-Net net:sub:universe, sACN from 1). */
export const outName = (protocol: 'artnet' | 'sacn', n: number) => (protocol === 'sacn' ? `sACN ${n + 1}` : `Art-Net ${(n >> 8) & 127}:${(n >> 4) & 15}:${n & 15}`);
const newId = () => `node-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/**
 * Where the DMX goes: any number of nodes, each Art-Net or sACN, unicast or broadcast/multicast, with the universes it
 * gets (drag a universe onto a node). Find nodes asks the network (ArtPoll); another console sending the same
 * universes is flagged, since two sources on one universe is what makes lights flash.
 */
export default function OutputSetup() {
  // Kinelight sends to one node; Kinelight Pro (the network feature) to as many as you need.
  const manyNodes = useCan('network');
  const L = useLumen();
  const { show, status, networkForm: nf, setNetworkForm } = L;
  const nodes = nodesFrom(nf);
  const [found, setFound] = useState<DiscoveredNode[] | null>(null);
  const [finding, setFinding] = useState(false);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const first = useRef(true);

  const update = (next: Partial<NetworkForm>) => { setNetworkForm({ ...nf, ...next }); setDirty(true); };
  const setNodes = (list: OutputNode[]) => update({ nodes: list });
  const patchNode = (id: string, p: Partial<OutputNode>) => setNodes(nodes.map((n) => (n.id === id ? { ...n, ...p } : n)));
  const addUniverse = (id: string, out: number) => setNodes(nodes.map((n) => (n.id === id ? { ...n, all: false, universes: [...new Set([...(n.all ? [] : n.universes), out])].sort((a, b) => a - b) } : n)));

  // Changes save to the bridge on their own, a moment after you stop editing.
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (!dirty) return;
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`${L.bridgeBase()}/settings`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(nf) });
        if (r.ok) { setDirty(false); L.refreshStatus(); }
      } catch { /* bridge offline: shown below */ }
    }, 700);
    return () => clearTimeout(t);
  }, [nf, dirty, L]);

  const discover = async () => {
    setFinding(true);
    try {
      const r = await fetch(`${L.bridgeBase()}/discover`, { method: 'POST' });
      const d = (await r.json()) as { nodes: DiscoveredNode[] };
      setFound(d.nodes || []);
      L.notify(d.nodes?.length ? `Found ${d.nodes.length} Art-Net node${d.nodes.length === 1 ? '' : 's'}` : 'No nodes answered — check the Mac is on the lighting network and the right interface is chosen');
      L.refreshStatus();
    } catch { L.notify('Restart Kinelight to search the network'); }
    finally { setFinding(false); }
  };
  const addFound = (d: DiscoveredNode) => {
    const outs = new Set(show.universes.map((u) => u.output));
    const mine = d.outputs.filter((o) => outs.has(o));
    setNodes([...nodes.filter((n) => !(n.send === 'unicast' && !n.ip && n.all)), { id: newId(), name: d.shortName || d.longName || d.ip, protocol: 'artnet', send: 'unicast', ip: d.ip, universes: mine.length ? mine : d.outputs, all: false, enabled: true }]);
    L.notify(`${d.shortName || d.ip} added — it gets ${(mine.length ? mine : d.outputs).map((o) => uniLabel(o)).join(', ') || 'no universes yet: drag some onto it'}`);
  };
  const uniLabel = (out: number) => show.universes.find((u) => u.output === out)?.name || `Output ${out}`;
  const nodesFor = (out: number) => nodes.filter((n) => n.enabled !== false && (n.all || n.universes.includes(out)));
  const others = (status?.others || []).filter((o) => show.universes.some((u) => u.output === o.universe));
  const pings = status?.nodePings || {};

  return (
    <section className="panel output-setup">
      <div className="os-head">
        <div><h2>Where the DMX goes</h2><p>Send to as many nodes as you need. Drag a universe onto a node to give it that universe.</p></div>
        <div className="os-head-actions">
          <span className={'os-save ' + (dirty ? 'pending' : status ? 'saved' : 'off')}>{!status ? 'Bridge offline' : dirty ? 'Saving…' : <><Check size={13} />Saved</>}</span>
          <Button variant="outline" onClick={discover} disabled={finding || !status}><Radar size={15} />{finding ? 'Searching…' : 'Find nodes'}</Button>
          <Button disabled={!manyNodes && nodes.length >= 1} title={!manyNodes && nodes.length >= 1 ? 'More nodes are part of Kinelight Pro' : undefined} onClick={() => setNodes([...nodes, { id: newId(), name: `Node ${nodes.length + 1}`, protocol: 'artnet', send: 'unicast', ip: '', universes: [], all: false, enabled: true }])}>{!manyNodes && nodes.length >= 1 ? <Lock size={14} /> : <Plus size={15} />}Add node</Button>
        </div>
      </div>

      {others.length > 0 && <div className="os-warn" role="alert">
        <AlertTriangle size={16} />
        <div><strong>Another console is sending the same universes</strong>
          <ul>{others.map((o) => <li key={`${o.protocol}${o.ip}${o.universe}`}>{uniLabel(o.universe)} ({outName(o.protocol, o.universe)}) is also coming from {o.name ? `“${o.name}” ` : ''}{o.ip}{o.priority != null ? ` at priority ${o.priority}` : ''}</li>)}</ul>
          <span>Two sources on one universe make the lights flash or fight. Turn the other one off, give it different universes, or for sACN raise Kinelight&apos;s priority above theirs (Advanced, below).</span></div>
      </div>}

      <div className="os-unis" aria-label="Universes — drag onto a node">
        {show.universes.map((u) => {
          const to = nodesFor(u.output);
          return <div key={u.id} className={'os-uni' + (to.length ? '' : ' unsent')} draggable onDragStart={(e) => { e.dataTransfer.setData('text/lumen-universe', String(u.output)); e.dataTransfer.effectAllowed = 'copy'; }} title="Drag onto a node">
            <GripVertical size={13} /><strong>{u.name}</strong><small>{to.length ? `→ ${to.map((n) => n.name).join(', ')}` : 'not sent anywhere'}</small>
          </div>;
        })}
        {!show.universes.length && <p className="muted-note">No universes yet — patch some fixtures first.</p>}
      </div>

      <div className="os-nodes">
        {nodes.map((n) => {
          const ping = pings[n.id];
          return (
            <div key={n.id} className={'os-node' + (dragOver === n.id ? ' over' : '') + (n.enabled === false ? ' off' : '')}
              onContextMenu={(e) => L.openMenu(e, n.name, [
                { label: n.enabled === false ? 'Start sending' : 'Stop sending', run: () => patchNode(n.id, { enabled: n.enabled === false }) },
                { label: `${n.protocol === 'artnet' ? '✓ ' : ''}Art-Net`, run: () => patchNode(n.id, { protocol: 'artnet', send: n.send === 'multicast' ? 'broadcast' : n.send }) },
                { label: `${n.protocol === 'sacn' ? '✓ ' : ''}sACN`, run: () => patchNode(n.id, { protocol: 'sacn', send: n.send === 'broadcast' ? 'multicast' : n.send }) },
                { label: 'IP address…', run: () => { const ip = window.prompt('Node IP address', n.ip || ''); if (ip != null) patchNode(n.id, { ip: ip.trim(), send: 'unicast' }); } },
                { label: n.all ? 'Only the universes I pick' : 'Send every universe', run: () => patchNode(n.id, { all: !n.all }) },
                ...(!n.all ? show.universes.filter((u) => !n.universes.includes(u.output)).slice(0, 8).map((u) => ({ label: `Add ${u.name}`, run: () => addUniverse(n.id, u.output) })) : []),
                'sep',
                { label: `Remove ${n.name}`, danger: true, run: () => { if (nodes.length > 1 || window.confirm('Remove the only node? Nothing will be sent until you add one.')) setNodes(nodes.filter((x) => x.id !== n.id)); } },
              ])}
              onDragOver={(e) => { if (e.dataTransfer.types.includes('text/lumen-universe')) { e.preventDefault(); setDragOver(n.id); } }}
              onDragLeave={() => setDragOver((d) => (d === n.id ? null : d))}
              onDrop={(e) => { e.preventDefault(); setDragOver(null); const v = Number(e.dataTransfer.getData('text/lumen-universe')); if (Number.isInteger(v)) addUniverse(n.id, v); }}>
              <div className="os-node-top">
                <Router size={16} />
                <input className="os-name" aria-label="Node name" value={n.name} onChange={(e) => patchNode(n.id, { name: e.target.value })} />
                <label className="os-switch" title={n.enabled === false ? 'Not sending' : 'Sending'}><input type="checkbox" checked={n.enabled !== false} onChange={(e) => patchNode(n.id, { enabled: e.target.checked })} /><span>{n.enabled === false ? 'Off' : 'On'}</span></label>
                <button className="icon-btn" aria-label={`Remove ${n.name}`} title="Remove this node" onClick={() => { if (nodes.length > 1 || window.confirm('Remove the only node? Nothing will be sent until you add one.')) setNodes(nodes.filter((x) => x.id !== n.id)); }}><Trash2 size={14} /></button>
              </div>
              <div className="os-node-row">
                <div className="segmented" role="group" aria-label="Protocol">
                  <button className={n.protocol === 'artnet' ? 'active' : ''} onClick={() => patchNode(n.id, { protocol: 'artnet', send: n.send === 'multicast' ? 'broadcast' : n.send })}>Art-Net</button>
                  <button className={n.protocol === 'sacn' ? 'active' : ''} onClick={() => patchNode(n.id, { protocol: 'sacn', send: n.send === 'broadcast' ? 'multicast' : n.send })}>sACN</button>
                </div>
                <select aria-label="How to send" value={n.send} onChange={(e) => patchNode(n.id, { send: e.target.value as OutputNode['send'] })}>
                  <option value="unicast">To this IP only</option>
                  {n.protocol === 'artnet' ? <option value="broadcast">Broadcast (every Art-Net device)</option> : <option value="multicast">Multicast (standard sACN groups)</option>}
                </select>
              </div>
              {n.send === 'unicast' && <label className="os-ip">IP address
                <input value={n.ip} placeholder={n.protocol === 'sacn' ? '192.168.1.50' : '2.0.0.10'} onChange={(e) => patchNode(n.id, { ip: e.target.value.trim() })} inputMode="decimal" />
                {n.ip && <em className={ping?.reachable ? 'good' : 'bad'}>{ping ? (ping.reachable ? `${ping.ms?.toFixed(1)} ms` : 'not answering') : '…'}</em>}
              </label>}
              {n.protocol === 'sacn' && <label className="os-ip">Priority<input type="number" min={1} max={200} value={n.priority ?? nf.sacnPriority ?? 100} onChange={(e) => patchNode(n.id, { priority: Math.max(1, Math.min(200, Number(e.target.value) || 100)) })} /><small>Higher wins when two consoles send the same universe (default 100)</small></label>}
              <div className="os-drop">
                <label className="os-all"><input type="checkbox" checked={n.all} onChange={(e) => patchNode(n.id, { all: e.target.checked })} />Every universe</label>
                {!n.all && <div className="os-chips">
                  {n.universes.map((o) => <span key={o} className="os-chip">{uniLabel(o)}<small>{outName(n.protocol, o)}</small><button aria-label={`Remove ${uniLabel(o)} from ${n.name}`} onClick={() => patchNode(n.id, { universes: n.universes.filter((x) => x !== o) })}><X size={11} /></button></span>)}
                  <select className="os-add" aria-label={`Add a universe to ${n.name}`} value="" onChange={(e) => { if (e.target.value !== '') addUniverse(n.id, Number(e.target.value)); }}>
                    <option value="">{n.universes.length ? '+ Add' : 'Drop universes here, or pick…'}</option>
                    {show.universes.filter((u) => !n.universes.includes(u.output)).map((u) => <option key={u.id} value={u.output}>{u.name}</option>)}
                  </select>
                </div>}
              </div>
            </div>
          );
        })}
      </div>

      {found && <div className="os-found">
        <h3>On the network <small>{found.length ? `${found.length} Art-Net node${found.length === 1 ? '' : 's'} answered` : 'nothing answered'}</small></h3>
        {found.map((d) => {
          const added = nodes.some((n) => n.ip === d.ip);
          return <div key={`${d.ip}#${d.bindIndex}`} className="os-found-row">
            <Router size={16} />
            <div><strong>{d.shortName || d.ip}</strong><small>{d.longName && d.longName !== d.shortName ? `${d.longName} · ` : ''}{d.ip}{d.mac && d.mac !== '00:00:00:00:00:00' ? ` · ${d.mac}` : ''}</small></div>
            <div className="os-found-unis">{d.outputs.length ? d.outputs.map((o) => <span key={o} className={show.universes.some((u) => u.output === o) ? 'match' : ''} title={show.universes.some((u) => u.output === o) ? `${uniLabel(o)} in this show` : 'Not used in this show'}>{outName('artnet', o)}</span>) : <span>no outputs listed</span>}</div>
            <Button size="sm" variant={added ? 'ghost' : 'outline'} disabled={added || (!manyNodes && nodes.length >= 1)} title={!manyNodes && nodes.length >= 1 && !added ? 'More nodes are part of Kinelight Pro' : undefined} onClick={() => addFound(d)}>{added ? 'Added' : 'Add node'}</Button>
          </div>;
        })}
        {!found.length && <p className="muted-note">sACN-only nodes don&apos;t answer searches — add them by IP, or use multicast. Check the Mac interface below is the one on the lighting network.</p>}
      </div>}

      <div className="os-mac">
        <label>Mac network<select value={nf.interfaceIp} onChange={(e) => update({ interfaceIp: e.target.value })}><option value="">Automatic</option>{status?.interfaces.map((i) => <option key={i.address} value={i.address}>{i.name} · {i.address}</option>)}</select></label>
        <label>Refresh rate<select value={nf.fps} onChange={(e) => update({ fps: Number(e.target.value) })}>{[20, 25, 30, 40, 44].map((n) => <option key={n} value={n}>{n} per second{n === 30 ? ' (steady on most nodes)' : ''}</option>)}</select></label>
        <label className="os-switch big"><input type="checkbox" checked={nf.enabled} onChange={(e) => update({ enabled: e.target.checked })} /><span>{nf.enabled ? 'Output on' : 'Output off'}</span></label>
      </div>

      <details className="os-adv">
        <summary>Advanced — sACN priority and name, Art-Net sync</summary>
        <div className="field-grid three">
          <label>sACN priority (all nodes)<input type="number" min={1} max={200} value={nf.sacnPriority ?? 100} onChange={(e) => update({ sacnPriority: Math.max(1, Math.min(200, Number(e.target.value) || 100)) })} /></label>
          <label>Name other devices see<input value={nf.sourceName ?? 'Kinelight'} maxLength={63} onChange={(e) => update({ sourceName: e.target.value })} /></label>
          <label className="toggle-row"><input type="checkbox" checked={!!nf.artSync} onChange={(e) => update({ artSync: e.target.checked })} /><span><strong>Art-Net sync</strong><small>Nodes that support ArtSync change all universes together</small></span></label>
        </div>
        <ul className="os-tips">
          <li><b>Lights flashing?</b> Usually two things sending the same universe — another console, a second Kinelight window, or the old Kinelight app. Kinelight now warns about all of these.</li>
          <li>Each sACN universe is a stream of its own, numbered in order and with a fixed source ID, so nodes don&apos;t mistake Kinelight for two consoles.</li>
          <li>If one node flickers at full rate, try a refresh rate of 30.</li>
        </ul>
      </details>
    </section>
  );
}

/**
 * On the Patch screen: where each universe goes — its output universe number (Art-Net / sACN) and which nodes get it.
 * Click a node to send this universe to it or stop.
 */
export function UniverseRouting() {
  const L = useLumen();
  const { show, setShow, networkForm: nf, setNetworkForm } = L;
  const nodes = nodesFrom(nf);
  const [saving, setSaving] = useState(false);
  const save = async (next: NetworkForm) => {
    setNetworkForm(next); setSaving(true);
    try { await fetch(`${L.bridgeBase()}/settings`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) }); L.refreshStatus(); }
    catch { L.notify('Restart Kinelight to save where universes go'); }
    finally { setSaving(false); }
  };
  const toggle = (nodeId: string, out: number) => {
    const list = nodes.map((n) => {
      if (n.id !== nodeId) return n;
      // "Every universe" becomes an explicit list the moment one is taken off.
      const cur = n.all ? show.universes.map((u) => u.output) : n.universes;
      const has = cur.includes(out);
      return { ...n, all: false, universes: (has ? cur.filter((x) => x !== out) : [...cur, out]).sort((a, b) => a - b) };
    });
    void save({ ...nf, nodes: list });
  };
  const setOutput = (id: number, out: number) => setShow((s) => ({ ...s, universes: s.universes.map((u) => (u.id === id ? { ...u, output: Math.max(0, Math.min(32767, out)) } : u)) }));
  const shared = (out: number) => show.universes.filter((u) => u.enabled && u.output === out).length > 1;
  const proto = nf.protocol;
  return (
    <section className="panel routing">
      <div className="routing-head"><div><h2>Universe outputs</h2><p>Set the output universe each one is sent as, and tap the nodes that should get it.</p></div>
        <div className="os-head-actions">{saving && <span className="os-save pending">Saving…</span>}<Button size="sm" variant="outline" onClick={() => L.go('network')}>Nodes &amp; network</Button></div></div>
      <div className="table-wrap"><table className="routing-table">
        <thead><tr><th>Universe</th><th>Lights</th><th>Sent as</th><th>Nodes</th><th>On</th></tr></thead>
        <tbody>{show.universes.map((u) => {
          const fx = show.fixtures.filter((f) => f.universe === u.id);
          return <tr key={u.id} className={u.enabled ? '' : 'off'}>
            <td><input className="routing-name" aria-label="Universe name" value={u.name} onChange={(e) => setShow((s) => ({ ...s, universes: s.universes.map((x) => (x.id === u.id ? { ...x, name: e.target.value } : x)) }))} /></td>
            <td className="muted">{fx.length} · {fx.reduce((n, f) => n + f.channels, 0)}/512</td>
            <td>
              <div className="routing-out">
                {proto === 'sacn'
                  ? <label>sACN<input type="number" min={1} max={63999} value={u.output + 1} onChange={(e) => setOutput(u.id, Number(e.target.value) - 1)} aria-label={`${u.name} sACN universe`} /></label>
                  : <>
                    <label>Net<input type="number" min={0} max={127} value={(u.output >> 8) & 127} onChange={(e) => setOutput(u.id, ((Number(e.target.value) & 127) << 8) | (u.output & 255))} aria-label={`${u.name} Art-Net net`} /></label>
                    <label>Sub<input type="number" min={0} max={15} value={(u.output >> 4) & 15} onChange={(e) => setOutput(u.id, (u.output & ~0xf0) | ((Number(e.target.value) & 15) << 4))} aria-label={`${u.name} Art-Net sub-net`} /></label>
                    <label>Uni<input type="number" min={0} max={15} value={u.output & 15} onChange={(e) => setOutput(u.id, (u.output & ~0x0f) | (Number(e.target.value) & 15))} aria-label={`${u.name} Art-Net universe`} /></label>
                  </>}
                <small>{proto === 'sacn' ? `Art-Net ${outName('artnet', u.output)}` : `= ${u.output} · sACN ${u.output + 1}`}</small>
                {shared(u.output) && <em className="routing-warn">Same output as another universe</em>}
              </div>
            </td>
            <td><div className="routing-nodes">
              {nodes.map((n) => {
                const on = n.enabled !== false && (n.all || n.universes.includes(u.output));
                return <button key={n.id} className={'routing-node' + (on ? ' on' : '') + (n.enabled === false ? ' disabled' : '')} aria-pressed={on} onClick={() => toggle(n.id, u.output)} title={`${n.name}: ${n.protocol === 'sacn' ? 'sACN' : 'Art-Net'} ${n.send === 'unicast' ? n.ip || 'no IP yet' : n.send}${n.enabled === false ? ' (node switched off)' : ''}`}>
                  {on ? <Check size={12} /> : <Plus size={12} />}{n.name}<small>{outName(n.protocol, u.output)}</small>
                </button>;
              })}
              {!nodes.length && <span className="muted">No nodes yet</span>}
            </div></td>
            <td><label className="switch"><input type="checkbox" checked={u.enabled} onChange={(e) => setShow((s) => ({ ...s, universes: s.universes.map((x) => (x.id === u.id ? { ...x, enabled: e.target.checked } : x)) }))} /><span /></label></td>
          </tr>;
        })}</tbody>
      </table></div>
    </section>
  );
}
