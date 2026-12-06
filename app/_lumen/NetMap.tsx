'use client';
import type { PeerStatus } from './peerLink';

/** Network page: this Mac's addresses, and a live picture of everything it is talking to. */
type Lvl = 'ok' | 'warn' | 'bad' | 'off';
export type MapNode = { id: string; name: string; ip: string; lvl: Lvl; ms: number | null; pps: number; reachable: boolean | null; universes: number };
export type MapPhone = { ip: string; device: string; on: string; agoMs: number; lastCmd: string };
type Card = { name: string; address: string; netmask: string };

const colour: Record<Lvl, string> = { ok: '#49c98a', warn: '#ffb020', bad: '#ff5a5f', off: '#5b635d' };

export function AddressStrip({ cards, lightsIp, remoteIp, peerIp }: { cards: Card[]; lightsIp: string; remoteIp: string; peerIp?: string }) {
  const sameNet = (a: string, b: string, mask: string) => { const p = (x: string) => x.split('.').map(Number), A = p(a), B = p(b), M = p(mask); return A.length === 4 && B.length === 4 && A.every((v, i) => (v & M[i]) === (B[i] & M[i])); };
  const copy = (t: string) => { void navigator.clipboard?.writeText(t); };
  return (
    <section className="panel nm-section net-addr">
      <div className="nm-head"><h2>This Mac&apos;s addresses</h2><span>{cards.length ? 'One line for each network this Mac is on' : 'This Mac is not on any network'}</span></div>
      {cards.map((c) => {
        const uses = [(!lightsIp || lightsIp === c.address) && 'lights', (!remoteIp || remoteIp === c.address) && 'iPad & phone remote', peerIp && sameNet(c.address, peerIp.split(':')[0], c.netmask) && 'the other Mac'].filter(Boolean);
        return <div className="net-addr-row" key={c.name + c.address}><b>{c.name}</b><code>{c.address}</code><small>{uses.length ? uses.join(' · ') : 'not used by Kinelight'}</small><button className="chip-btn" onClick={() => copy(c.address)} title="Copy this address">Copy</button></div>;
      })}
      {!!lightsIp && !cards.some((c) => c.address === lightsIp) && <p className="sfx-warn">The lights are set to go out of {lightsIp}, but no network on this Mac has that address now — check the cable or adaptor.</p>}
      {!!remoteIp && !cards.some((c) => c.address === remoteIp) && <p className="sfx-warn">The remote is offered on {remoteIp}, but that network isn&apos;t connected — iPads can&apos;t reach it until it is back.</p>}
    </section>
  );
}

/**
 * The map: this Mac in the middle, the nodes on the right, what controls it on the left. A line only moves when
 * something is really being sent along it; its colour is that link's health.
 */
export function NetMap({ nodes, phones, osc, peer, myIp, sending, onNode }: { nodes: MapNode[]; phones: MapPhone[]; osc: { lvl: Lvl; text: string } | null; peer: PeerStatus | null; myIp: string; sending: boolean; onNode: (id: string) => void }) {
  type Dot = { key: string; name: string; sub: string; lvl: Lvl; flow: 'out' | 'in' | 'both' | 'none'; click?: () => void };
  const right: Dot[] = nodes.map((n) => ({ key: n.id, name: n.name, sub: n.lvl === 'off' ? 'switched off' : n.reachable === false ? `${n.ip} · no answer` : `${n.ip}${n.ms != null ? ` · ${n.ms} ms` : ''} · ${n.universes} universe${n.universes === 1 ? '' : 's'}`, lvl: n.reachable === false && n.lvl !== 'off' ? 'bad' : n.lvl, flow: sending && n.pps > 0 ? 'out' : 'none', click: () => onNode(n.id) }));
  const left: Dot[] = [
    ...(peer?.enabled ? [{ key: 'peer', name: peer.other?.role === 'main' ? 'Main Mac' : peer.other?.role === 'backup' ? 'Backup Mac' : 'The other Mac', sub: peer.other?.heard ? `${peer.ip} · ${peer.other.onAir ? 'on air' : 'standing by'}${peer.link.rttMs != null ? ` · ${peer.link.rttMs} ms` : ''}` : `${peer.ip || 'no address'} · no answer`, lvl: (peer.other?.heard ? 'ok' : 'bad') as Lvl, flow: (peer.other?.heard ? 'both' : 'none') as Dot['flow'] }] : []),
    ...phones.filter((p) => p.agoMs < 60000).map((p) => ({ key: 'ph' + p.ip, name: p.device && p.device !== 'browser' ? p.device : 'Remote', sub: `${p.ip}${p.on ? ` → this Mac on ${p.on}` : ''} · ${p.agoMs < 5000 ? 'connected' : `last seen ${Math.round(p.agoMs / 1000)} s ago`}`, lvl: (p.agoMs < 5000 ? 'ok' : 'warn') as Lvl, flow: (p.agoMs < 2500 ? 'in' : 'none') as Dot['flow'] })),
    ...(osc && osc.lvl !== 'off' ? [{ key: 'osc', name: 'OSC', sub: osc.text, lvl: osc.lvl, flow: (osc.lvl === 'ok' ? 'in' : 'none') as Dot['flow'] }] : []),
  ];
  const rows = Math.max(right.length, left.length, 2), H = Math.max(190, rows * 54 + 40), W = 960, cx = W / 2, cy = H / 2;
  const y = (i: number, n: number) => (n <= 1 ? cy : 30 + (i * (H - 60)) / (n - 1));
  const line = (d: Dot, x: number, yy: number, side: 'l' | 'r') => {
    const x0 = side === 'r' ? cx + 92 : cx - 92, path = `M ${x0} ${cy} C ${(x0 + x) / 2} ${cy}, ${(x0 + x) / 2} ${yy}, ${x} ${yy}`;
    // Drawn from this Mac outwards; "in" runs the dashes the other way.
    return <g key={'l' + d.key}>
      <path d={path} fill="none" stroke={colour[d.lvl]} strokeOpacity={d.lvl === 'off' ? 0.35 : 0.5} strokeWidth={2} strokeDasharray={d.lvl === 'bad' ? '3 7' : undefined} />
      {d.flow !== 'none' && <path d={path} fill="none" stroke={colour[d.lvl]} strokeWidth={3} strokeLinecap="round" strokeDasharray="2 22" className={'net-flow ' + ((d.flow === 'out') === (side === 'r') || d.flow === 'both' ? 'fwd' : 'rev')} />}
      {d.flow === 'both' && <path d={path} fill="none" stroke={colour[d.lvl]} strokeWidth={3} strokeLinecap="round" strokeDasharray="2 22" className="net-flow rev" />}
    </g>;
  };
  const dot = (d: Dot, x: number, yy: number, side: 'l' | 'r') => (
    <g key={d.key} className={'net-dot' + (d.click ? ' can' : '')} onClick={d.click}>
      <circle cx={x} cy={yy} r={8} fill={colour[d.lvl]} />{d.lvl === 'ok' && d.flow !== 'none' && <circle cx={x} cy={yy} r={8} fill="none" stroke={colour[d.lvl]} className="net-ring" />}
      <text x={side === 'r' ? x + 16 : x - 16} y={yy - 2} textAnchor={side === 'r' ? 'start' : 'end'} className="net-name">{d.name}</text>
      <text x={side === 'r' ? x + 16 : x - 16} y={yy + 13} textAnchor={side === 'r' ? 'start' : 'end'} className="net-sub">{d.sub}</text>
    </g>
  );
  const onAir = !peer?.enabled || peer.onAir;
  return (
    <section className="panel nm-section net-map">
      <div className="nm-head"><h2>Live map</h2><span>Lines move only while something is being sent. Green answering · amber slow or quiet · red no answer. Click a node to edit it.</span></div>
      <p className="net-remotes">{(() => { const on = phones.filter((p) => p.agoMs < 5000); return on.length ? <>Connected now: {on.map((p, i) => <span key={p.ip}>{i ? ', ' : ''}<b>{p.device && p.device !== 'browser' ? p.device : 'Remote'}</b> <code>{p.ip}</code>{p.on ? <> on <code>{p.on}</code></> : null}</span>)}</> : 'No iPad or phone is connected right now.'; })()}</p>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Everything this Mac is talking to">
        {right.map((d, i) => line(d, cx + 250, y(i, right.length), 'r'))}
        {left.map((d, i) => line(d, cx - 250, y(i, left.length), 'l'))}
        <rect x={cx - 92} y={cy - 36} width={184} height={72} rx={12} className={'net-me' + (onAir ? ' on' : '')} />
        <text x={cx} y={cy - 10} textAnchor="middle" className="net-name big">THIS MAC</text>
        <text x={cx} y={cy + 8} textAnchor="middle" className="net-sub">{myIp || 'no network'}</text>
        <text x={cx} y={cy + 24} textAnchor="middle" className={'net-sub ' + (onAir ? 'air' : '')}>{peer?.enabled ? (peer.onAir ? 'ON AIR' : 'STANDING BY') : sending ? 'sending to the lights' : 'not sending'}</text>
        {right.map((d, i) => dot(d, cx + 250, y(i, right.length), 'r'))}
        {left.map((d, i) => dot(d, cx - 250, y(i, left.length), 'l'))}
        {!right.length && <text x={cx + 250} y={cy + 4} textAnchor="middle" className="net-sub">No nodes set up — Output setup</text>}
        {!left.length && <text x={cx - 250} y={cy + 4} textAnchor="middle" className="net-sub">No iPad, phone or second Mac connected</text>}
      </svg>
    </section>
  );
}
