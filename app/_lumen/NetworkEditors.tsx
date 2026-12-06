'use client';
/**
 * Pop-out windows for editing connections straight from the Network monitor: one per node, the output basics,
 * OSC & MIDI, the phone remote and backups. Several can be open at once; drag them anywhere, they remember where.
 * Every change saves to the bridge on its own a moment after you stop typing.
 */
import { Plus, Radar, Trash2, Lock } from 'lucide-react';
import { useEffect, useRef } from 'react';
import FloatPanel from './FloatPanel';
import { nodesFrom } from './OutputSetup';
import { BackupsCard, MidiOscCard, PhoneRemoteCard } from './RemoteSettings';
import Locked, { useCan } from './Locked';
import { useLumen } from './context';
import type { NetworkForm, OutputNode } from './types';
import { Button } from './ui';

export type EditKey = `node:${string}` | 'output' | 'osc' | 'phone' | 'backup';

/** Change bridge settings: updates Kinelight at once, sends to the bridge 500 ms after the last change. */
export function useNetSave() {
  const L = useLumen();
  const timer = useRef(0), latest = useRef<NetworkForm>(L.networkForm);
  latest.current = L.networkForm;
  useEffect(() => () => clearTimeout(timer.current), []);
  return (patch: Partial<NetworkForm>) => {
    const next = { ...latest.current, ...patch };
    latest.current = next;
    L.setNetworkForm(next);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      try {
        const r = await fetch(`${L.bridgeBase()}/settings`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(latest.current) });
        if (!r.ok) throw new Error();
        L.refreshStatus();
      } catch { L.notify('Could not save — the Kinelight bridge isn\'t answering. Try restarting Kinelight.'); }
    }, 500);
  };
}

export function newNode(nf: NetworkForm): OutputNode {
  const n = nodesFrom(nf).length + 1;
  return { id: `node-${Date.now().toString(36)}`, name: `Node ${n}`, protocol: 'artnet', send: 'unicast', ip: '', universes: [], all: false, enabled: true };
}

function NodeEditor({ id, onClose, offset }: { id: string; onClose: () => void; offset: number }) {
  const L = useLumen();
  const save = useNetSave();
  const nodes = nodesFrom(L.networkForm);
  const n = nodes.find((x) => x.id === id);
  if (!n) return null;
  const patch = (p: Partial<OutputNode>) => save({ nodes: nodes.map((x) => (x.id === id ? { ...x, ...p } : x)) });
  const outs = [...new Set([...L.show.universes.map((u) => u.output), ...n.universes])].sort((a, b) => a - b);
  const label = (u: number) => (n.protocol === 'sacn' ? `sACN ${u + 1}` : `Art-Net ${u}`);
  const toggleU = (u: number) => patch({ all: false, universes: n.universes.includes(u) ? n.universes.filter((x) => x !== u) : [...n.universes, u].sort((a, b) => a - b) });
  const found = (L.status?.discovered || []).filter((d) => d.ip !== n.ip);
  const ipBad = n.send === 'unicast' && n.ip && !/^(\d{1,3}\.){3}\d{1,3}$/.test(n.ip);
  return (
    <FloatPanel id={`net-node-${id}`} title={`Node · ${n.name || 'unnamed'}`} initial={{ x: 380 + offset, y: 120 + offset, w: 420, h: 560 }} onClose={onClose}>
      <div className="ne-body">
        <label className="ne-check"><input type="checkbox" checked={n.enabled} onChange={(e) => patch({ enabled: e.target.checked })} /> Send to this node</label>
        <label>Name<input value={n.name} onChange={(e) => patch({ name: e.target.value })} /></label>
        <div className="ne-field"><span>Protocol</span>
          <div className="ne-seg">
            <button className={n.protocol === 'artnet' ? 'on' : ''} onClick={() => patch({ protocol: 'artnet', send: n.send === 'multicast' ? 'unicast' : n.send })}>Art-Net</button>
            <button className={n.protocol === 'sacn' ? 'on' : ''} onClick={() => patch({ protocol: 'sacn', send: n.send === 'broadcast' ? 'multicast' : n.send })}>sACN</button>
          </div></div>
        <div className="ne-field"><span>How it’s sent</span>
          <div className="ne-seg">
            <button className={n.send === 'unicast' ? 'on' : ''} onClick={() => patch({ send: 'unicast' })}>Straight to its IP</button>
            {n.protocol === 'artnet'
              ? <button className={n.send === 'broadcast' ? 'on' : ''} onClick={() => patch({ send: 'broadcast' })}>Broadcast</button>
              : <button className={n.send === 'multicast' ? 'on' : ''} onClick={() => patch({ send: 'multicast' })}>Multicast</button>}
          </div>
          <small>{n.send === 'unicast' ? 'Best — only this node gets the packets.' : n.send === 'broadcast' ? 'Every device on the network gets every universe.' : 'Each universe goes to its 239.255.x.x group.'}</small></div>
        {n.send === 'unicast' && <label>IP address<input value={n.ip} placeholder="e.g. 2.0.0.10" onChange={(e) => patch({ ip: e.target.value.trim() })} className={ipBad ? 'bad' : ''} />
          {ipBad && <small className="bad">That doesn’t look like an IP address</small>}
          {found.length > 0 && <div className="ne-found">{found.slice(0, 6).map((d) => <button key={d.ip + d.bindIndex} onClick={() => patch({ ip: d.ip, name: n.name.startsWith('Node ') ? d.shortName || n.name : n.name })}>{d.shortName || d.longName || 'Node'} <code>{d.ip}</code></button>)}</div>}
        </label>}
        <div className="ne-field"><span>Universes</span>
          <label className="ne-check"><input type="checkbox" checked={n.all} onChange={(e) => patch({ all: e.target.checked })} /> Every universe in the show</label>
          {!n.all && <div className="ne-chips">{outs.length ? outs.map((u) => <button key={u} className={n.universes.includes(u) ? 'on' : ''} onClick={() => toggleU(u)}>{label(u)}</button>) : <small>No universes in the show yet.</small>}</div>}
        </div>
        {n.protocol === 'sacn' && <label>sACN priority (1–200)<input type="number" min={1} max={200} value={n.priority ?? L.networkForm.sacnPriority ?? 100} onChange={(e) => patch({ priority: Math.max(1, Math.min(200, Number(e.target.value) || 100)) })} /><small>Higher wins when two consoles send the same universe.</small></label>}
        <div className="ne-actions">
          <Button variant="outline" onClick={async () => { try { await fetch(`${L.bridgeBase()}/discover`, { method: 'POST' }); L.refreshStatus(); } catch { L.notify('The bridge is not running'); } }}><Radar size={14} />Find nodes</Button>
          <Button variant="ghost" onClick={() => { if (window.confirm(`Remove ${n.name}? Kinelight stops sending to it.`)) { save({ nodes: nodes.filter((x) => x.id !== id) }); onClose(); } }}><Trash2 size={14} />Remove</Button>
        </div>
      </div>
    </FloatPanel>
  );
}

function OutputEditor({ onClose, interfaces }: { onClose: () => void; interfaces: { name: string; address: string }[] }) {
  const L = useLumen();
  const save = useNetSave();
  const nf = L.networkForm;
  return (
    <FloatPanel id="net-output" title="Output — all nodes" initial={{ x: 300, y: 100, w: 400, h: 520 }} onClose={onClose}>
      <div className="ne-body">
        <label className="ne-check"><input type="checkbox" checked={nf.enabled} onChange={(e) => save({ enabled: e.target.checked })} /> Send to the lights</label>
        <label>Network card<select value={nf.interfaceIp} onChange={(e) => save({ interfaceIp: e.target.value })}>
          <option value="">All network cards</option>
          {interfaces.map((i) => <option key={i.name + i.address} value={i.address}>{i.name} — {i.address}</option>)}
        </select><small>Pick the one on the lighting network so broadcasts and multicast leave the right way.</small></label>
        <label>Frames per second<input type="number" min={1} max={60} value={nf.fps} onChange={(e) => save({ fps: Math.max(1, Math.min(60, Number(e.target.value) || 40)) })} /><small>40 is standard. Lower it if an old node struggles.</small></label>
        <label className="ne-check"><input type="checkbox" checked={!!nf.artSync} onChange={(e) => save({ artSync: e.target.checked })} /> ArtSync (Art-Net nodes change all universes together)</label>
        <label>Source name<input value={nf.sourceName || ''} placeholder="Kinelight" onChange={(e) => save({ sourceName: e.target.value.slice(0, 60) })} /><small>What other consoles and sACN nodes show for Kinelight.</small></label>
        <label>sACN priority (1–200)<input type="number" min={1} max={200} value={nf.sacnPriority ?? 100} onChange={(e) => save({ sacnPriority: Math.max(1, Math.min(200, Number(e.target.value) || 100)) })} /></label>
        <div className="ne-actions"><Button variant="outline" onClick={() => { L.go('network'); onClose(); }}>Full output setup</Button></div>
      </div>
    </FloatPanel>
  );
}

const Wrap = ({ id, title, onClose, children, at }: { id: string; title: string; onClose: () => void; children: React.ReactNode; at: number }) => (
  <FloatPanel id={id} title={title} initial={{ x: 420 + at, y: 90 + at, w: 520, h: 620 }} onClose={onClose}><div className="ne-body ne-cards">{children}</div></FloatPanel>
);

/** All the open editor windows. */
export function NetworkEditors({ open, close, interfaces }: { open: EditKey[]; close: (k: EditKey) => void; interfaces: { name: string; address: string }[] }) {
  return <>{open.map((k, i) => {
    const at = i * 24, c = () => close(k);
    if (k.startsWith('node:')) return <NodeEditor key={k} id={k.slice(5)} onClose={c} offset={at} />;
    if (k === 'output') return <OutputEditor key={k} onClose={c} interfaces={interfaces} />;
    if (k === 'osc') return <Wrap key={k} id="net-osc" title="OSC & MIDI" onClose={c} at={at}><MidiOscCard /></Wrap>;
    if (k === 'phone') return <Wrap key={k} id="net-phone" title="Phone remote" onClose={c} at={at}><Locked feature="phone_remote" inline><PhoneRemoteCard /></Locked></Wrap>;
    if (k === 'backup') return <Wrap key={k} id="net-backup" title="Backups" onClose={c} at={at}><BackupsCard /></Wrap>;
    return null;
  })}</>;
}

export function AddNodeButton({ onAdded }: { onAdded: (id: string) => void }) {
  const L = useLumen();
  const save = useNetSave();
  const many = useCan('network');
  const full = !many && nodesFrom(L.networkForm).length >= 1;
  return <Button variant="outline" disabled={full} title={full ? 'More nodes are part of Kinelight Pro' : undefined} onClick={() => { const n = newNode(L.networkForm); save({ nodes: [...nodesFrom(L.networkForm), n] }); onAdded(n.id); }}>{full ? <Lock size={14} /> : <Plus size={14} />}Add node</Button>;
}
