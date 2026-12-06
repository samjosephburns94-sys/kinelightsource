// Kinelight's DMX output: Art-Net and sACN (E1.31) to one or more nodes, node discovery (ArtPoll), and spotting other
// consoles sending the same universes (the usual cause of lights flashing: two sources fighting over a universe).
import { createSocket } from 'node:dgram';
import { randomBytes } from 'node:crypto';
import { networkInterfaces } from 'node:os';

export const SACN_PORT = 5568, ARTNET_PORT = 6454;
const SACN_DISCOVERY = '239.255.250.214';

export function interfaces() {
  return Object.entries(networkInterfaces()).flatMap(([name, entries]) => (entries || []).filter((i) => i.family === 'IPv4' && !i.internal).map((i) => ({ name, address: i.address, netmask: i.netmask })));
}
const toInt = (ip) => ip.split('.').reduce((n, x) => ((n << 8) | (Number(x) & 255)) >>> 0, 0);
const toIp = (n) => [24, 16, 8, 0].map((s) => (n >>> s) & 255).join('.');
/** The directed broadcast address of an interface (2.0.0.5/255.0.0.0 → 2.255.255.255). */
export function broadcastOf(address, netmask) { const a = toInt(address), m = toInt(netmask); return toIp((a | (~m >>> 0)) >>> 0); }
export function sacnMulticast(universe) { const v = universe + 1; return `239.255.${(v >> 8) & 0xff}.${v & 0xff}`; }

/** Settings from before nodes existed (one destination for everything) become a single node. */
export function nodesOf(settings) {
  if (Array.isArray(settings.nodes) && settings.nodes.length) return settings.nodes;
  const sacn = settings.protocol === 'sacn';
  return [{ id: 'node-1', name: 'Node 1', protocol: sacn ? 'sacn' : 'artnet', send: settings.autoTarget ? (sacn ? 'multicast' : 'broadcast') : 'unicast', ip: settings.targetIp || '', universes: [], all: true, enabled: true }];
}

// ---------- packets ----------

function artDmx(universe, data, seq) {
  const p = Buffer.alloc(18 + 512);
  p.write('Art-Net\0', 0, 'ascii'); p.writeUInt16LE(0x5000, 8); p.writeUInt16BE(14, 10);
  p[12] = seq; p[13] = 0; p[14] = universe & 0xff; p[15] = (universe >> 8) & 0x7f;
  p.writeUInt16BE(512, 16); data.copy(p, 18, 0, 512); return p;
}
function artSync() { const p = Buffer.alloc(14); p.write('Art-Net\0', 0, 'ascii'); p.writeUInt16LE(0x5200, 8); p.writeUInt16BE(14, 10); return p; }
function artPoll() {
  const p = Buffer.alloc(14); p.write('Art-Net\0', 0, 'ascii'); p.writeUInt16LE(0x2000, 8); p.writeUInt16BE(14, 10);
  p[12] = 0x02; // send me ArtPollReply when something changes
  p[13] = 0x10; return p;
}
function name64(buf, at, text) { buf.fill(0, at, at + 64); buf.write(String(text || 'Kinelight').slice(0, 63), at, 'utf8'); }
function sacnDmx(universe, data, seq, cid, o) {
  const p = Buffer.alloc(126 + 512);
  p.writeUInt16BE(0x0010, 0); p.writeUInt16BE(0, 2); p.write('ASC-E1.17\0\0\0', 4, 'ascii');
  p.writeUInt16BE(0x7000 | (p.length - 16), 16); p.writeUInt32BE(0x04, 18); cid.copy(p, 22, 0, 16);
  p.writeUInt16BE(0x7000 | (p.length - 38), 38); p.writeUInt32BE(0x02, 40); name64(p, 44, o.sourceName);
  p[108] = Math.max(1, Math.min(200, o.priority || 100)); p.writeUInt16BE(0, 109); p[111] = seq; p[112] = 0; p.writeUInt16BE(universe + 1, 113);
  p.writeUInt16BE(0x7000 | (p.length - 115), 115); p[117] = 0x02; p[118] = 0xa1; p.writeUInt16BE(0, 119); p.writeUInt16BE(1, 121); p.writeUInt16BE(513, 123); p[125] = 0;
  data.copy(p, 126, 0, 512); return p;
}
/** E1.31 universe discovery: tells everything on the network which universes Kinelight sends (every 10 s). */
function sacnDiscovery(list, cid, sourceName) {
  const u = list.slice(0, 512), p = Buffer.alloc(120 + u.length * 2);
  p.writeUInt16BE(0x0010, 0); p.writeUInt16BE(0, 2); p.write('ASC-E1.17\0\0\0', 4, 'ascii');
  p.writeUInt16BE(0x7000 | (p.length - 16), 16); p.writeUInt32BE(0x08, 18); cid.copy(p, 22, 0, 16);
  p.writeUInt16BE(0x7000 | (p.length - 38), 38); p.writeUInt32BE(0x02, 40); name64(p, 44, sourceName); p.writeUInt32BE(0, 108);
  p.writeUInt16BE(0x7000 | (p.length - 112), 112); p.writeUInt32BE(0x01, 114); p[118] = 0; p[119] = 0;
  u.forEach((x, i) => p.writeUInt16BE(x + 1, 120 + i * 2)); return p;
}

function parseArtPollReply(b, from) {
  const str = (s, e) => b.subarray(s, e).toString('ascii').replace(/\0.*$/s, '').trim();
  const ip = `${b[10]}.${b[11]}.${b[12]}.${b[13]}`, net = b[18] & 0x7f, sub = b[19] & 0x0f;
  const ports = Math.min(4, b.readUInt16BE(172) || 0), outs = [], ins = [];
  for (let i = 0; i < ports; i++) {
    const type = b[174 + i];
    if (type & 0x80) outs.push((net << 8) | (sub << 4) | (b[190 + i] & 0x0f));
    if (type & 0x40) ins.push((net << 8) | (sub << 4) | (b[186 + i] & 0x0f));
  }
  const mac = b.length > 206 ? [...b.subarray(201, 207)].map((x) => x.toString(16).padStart(2, '0')).join(':') : '';
  return { ip: ip === '0.0.0.0' ? from : ip, shortName: str(26, 44), longName: str(44, 108), outputs: outs, inputs: ins, mac, bindIndex: b.length > 211 ? b[211] : 0, sacn: !!(b.length > 212 && b[212] & 0x10) };
}

// ---------- the sender ----------

export function createOutput({ getSettings, saveSettings, universes, onSent }) {
  let s = getSettings();
  if (!s.cid || !/^[0-9a-f]{32}$/.test(s.cid)) { s.cid = randomBytes(16).toString('hex'); saveSettings?.(s); }
  let cid = Buffer.from(s.cid, 'hex');
  const seq = new Map(); // per node + universe (receivers check each stream's order)
  const next = (k) => { const n = ((seq.get(k) || 0) + 1) & 255; seq.set(k, n); return n; };
  const found = new Map();      // Art-Net nodes that answered ArtPoll: ip#bind → reply
  const others = new Map();     // other sources on our universes: key → { protocol, ip, name, universe, priority, at }
  const sacnSources = new Map(); // sACN sources announcing themselves (universe discovery): cid → {...}
  let send = null, artIn = null, sacnIn = null, boundTo = null, joined = new Set();
  const myIps = () => new Set(Object.values(networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4').map((i) => i.address));

  function openSockets() {
    const want = s.interfaceIp || '';
    if (send && boundTo === want) return;
    for (const x of [send, artIn, sacnIn]) try { x?.close(); } catch {}
    send = artIn = sacnIn = null; joined = new Set(); boundTo = want;
    // Sending socket, on the chosen network card (so broadcasts and multicast leave by the right one).
    send = createSocket({ type: 'udp4', reuseAddr: true });
    send.on('error', () => {});
    send.bind({ address: want || undefined, port: 0 }, () => {
      try { send.setBroadcast(true); send.setMulticastTTL(8); send.setMulticastLoopback(false); if (want) send.setMulticastInterface(want); } catch {}
    });
    // Listening on Art-Net's port: ArtPollReply from nodes, and ArtDmx from any other console.
    artIn = createSocket({ type: 'udp4', reuseAddr: true });
    artIn.on('error', () => {});
    artIn.on('message', (b, r) => {
      if (b.length < 12 || b.toString('ascii', 0, 7) !== 'Art-Net') return;
      const op = b.readUInt16LE(8);
      if (op === 0x2100 && b.length >= 207) { const n = parseArtPollReply(b, r.address); found.set(`${n.ip}#${n.bindIndex}`, { ...n, at: Date.now() }); }
      else if (op === 0x5000 && b.length >= 18 && !myIps().has(r.address)) {
        const u = b[14] | ((b[15] & 0x7f) << 8);
        others.set(`artnet|${r.address}|${u}`, { protocol: 'artnet', ip: r.address, name: '', universe: u, priority: null, at: Date.now() });
      }
    });
    artIn.bind({ port: ARTNET_PORT, exclusive: false }, () => { try { artIn.setBroadcast(true); } catch {} });
    // Listening for sACN: discovery announcements, and data on the universes we send (another source = flashing).
    sacnIn = createSocket({ type: 'udp4', reuseAddr: true });
    sacnIn.on('error', () => {});
    sacnIn.on('message', (b, r) => {
      if (b.length < 126 || b.toString('ascii', 4, 13) !== 'ASC-E1.17') return;
      const theirCid = b.subarray(22, 38);
      if (theirCid.equals(cid)) return;
      const root = b.readUInt32BE(18), name = b.toString('utf8', 44, 108).replace(/\0.*$/s, '');
      if (root === 0x04) {
        const u = b.readUInt16BE(113) - 1;
        others.set(`sacn|${theirCid.toString('hex')}|${u}`, { protocol: 'sacn', ip: r.address, name, universe: u, priority: b[108], at: Date.now() });
      } else if (root === 0x08 && b.length >= 120) {
        const list = []; for (let i = 120; i + 1 < b.length; i += 2) list.push(b.readUInt16BE(i) - 1);
        sacnSources.set(theirCid.toString('hex'), { ip: r.address, name, universes: list, at: Date.now() });
      }
    });
    sacnIn.bind({ port: SACN_PORT, exclusive: false }, () => { join(SACN_DISCOVERY); });
  }
  function join(group) {
    if (!sacnIn || joined.has(group)) return;
    try { sacnIn.addMembership(group, s.interfaceIp || undefined); joined.add(group); } catch {}
  }

  /** Where one node's packets go. */
  function destination(node, universe) {
    if (node.protocol === 'sacn') return node.send === 'multicast' || !node.ip ? sacnMulticast(universe) : node.ip;
    if (node.send === 'broadcast' || !node.ip) {
      const nic = interfaces().find((i) => i.address === s.interfaceIp);
      return nic ? broadcastOf(nic.address, nic.netmask) : (s.addressFamily === '10' ? '10.255.255.255' : '2.255.255.255');
    }
    return node.ip;
  }
  const routes = (u) => nodesOf(s).filter((n) => n.enabled !== false && (n.all || (n.universes || []).includes(u)));

  // ---- counters for the Network monitor ----
  const nodeStats = new Map(); // node id → { packets, bytes, errors, lastError, lastAt, dest:Set, universes:Set, pps }
  const uniStats = new Map();  // universe → { packets, lastAt, pps, nodes:Set }
  const extra = { sync: 0, discovery: 0, polls: 0, syncAt: 0, discoveryAt: 0, pollAt: 0 };
  const stat = (m, k, mk) => { let v = m.get(k); if (!v) { v = mk(); m.set(k, v); } return v; };
  const newNode = () => ({ packets: 0, bytes: 0, errors: 0, lastError: '', lastErrorAt: 0, lastAt: 0, dest: new Set(), universes: new Set(), pps: 0, prev: 0 });
  setInterval(() => { for (const m of [nodeStats, uniStats]) for (const v of m.values()) { v.pps = v.packets - v.prev; v.prev = v.packets; } }, 1000).unref?.();

  let lastDiscovery = 0;
  function tick() {
    s = getSettings();
    setTimeout(tick, Math.round(1000 / Math.max(1, Math.min(60, Number(s.fps) || 40))));
    openSockets();
    if (!s.enabled || !send) return;
    const syncTo = new Set();
    const sacnUniverses = new Set();
    for (const [u, values] of universes) {
      for (const n of routes(u)) {
        const to = destination(n, u), key = `${n.id}|${u}`;
        const sacn = n.protocol === 'sacn';
        const pkt = sacn ? sacnDmx(u, values, next(key), cid, { priority: (n.priority ?? s.sacnPriority ?? 100) + (s.priorityBoost || 0), sourceName: s.sourceName || 'Kinelight' }) : artDmx(u, values, next(key));
        const ns = stat(nodeStats, n.id, newNode), us = stat(uniStats, u, () => ({ packets: 0, lastAt: 0, pps: 0, prev: 0, nodes: new Set() }));
        ns.dest.add(to); ns.universes.add(u); us.nodes.add(n.id);
        send.send(pkt, sacn ? SACN_PORT : ARTNET_PORT, to, (e) => {
          const now = Date.now();
          if (e) { ns.errors++; ns.lastError = e.code || e.message || 'send failed'; ns.lastErrorAt = now; return; }
          ns.packets++; ns.bytes += pkt.length; ns.lastAt = now; us.packets++; us.lastAt = now; onSent?.();
        });
        if (sacn) { sacnUniverses.add(u); join(sacnMulticast(u)); } else if (s.artSync) syncTo.add(to);
      }
    }
    // ArtSync: nodes that support it change all their universes together (no tearing between universes).
    for (const to of syncTo) send.send(artSync(), ARTNET_PORT, to, (e) => { if (!e) { extra.sync++; extra.syncAt = Date.now(); } });
    if (sacnUniverses.size && Date.now() - lastDiscovery > 10000) {
      lastDiscovery = Date.now();
      send.send(sacnDiscovery([...sacnUniverses].sort((a, b) => a - b), cid, s.sourceName || 'Kinelight'), SACN_PORT, SACN_DISCOVERY, (e) => { if (!e) { extra.discovery++; extra.discoveryAt = Date.now(); } });
    }
  }
  tick();

  return {
    /** ArtPoll every network the Mac is on; answers arrive for `ms`. */
    async discover(ms = 2500) {
      openSockets();
      const targets = new Set(['255.255.255.255', '2.255.255.255', '10.255.255.255', ...interfaces().map((i) => broadcastOf(i.address, i.netmask))]);
      for (const n of nodesOf(s)) if (n.ip && n.send === 'unicast') targets.add(n.ip);
      const since = Date.now(); extra.polls++; extra.pollAt = since;
      for (let round = 0; round < 2; round++) {
        for (const t of targets) { try { artIn?.send(artPoll(), ARTNET_PORT, t); } catch {} try { send?.send(artPoll(), ARTNET_PORT, t); } catch {} }
        await new Promise((r) => setTimeout(r, ms / 2));
      }
      return this.report(since);
    },
    report(since = Date.now() - 15000) {
      const now = Date.now();
      return {
        nodes: [...found.values()].filter((n) => n.at >= since - 60000).sort((a, b) => a.ip.localeCompare(b.ip, undefined, { numeric: true })),
        others: [...others.values()].filter((o) => now - o.at < 5000 && universes.has(o.universe)),
        sacnSources: [...sacnSources.values()].filter((x) => now - x.at < 30000),
      };
    },
    resetSequence() { seq.clear(); },
    /** Everything the Network monitor shows about DMX going out. */
    stats() {
      const now = Date.now(), list = nodesOf(s);
      return {
        enabled: !!s.enabled, fps: Number(s.fps) || 40, interfaceIp: s.interfaceIp || '', sourceName: s.sourceName || 'Kinelight', artSync: !!s.artSync,
        nodes: list.map((n) => { const v = nodeStats.get(n.id) || newNode(); const active = routes; return {
          id: n.id, name: n.name, protocol: n.protocol, send: n.send, ip: n.ip, enabled: n.enabled !== false, all: !!n.all,
          universes: [...universes.keys()].filter((u) => active(u).some((x) => x.id === n.id)).sort((a, b) => a - b),
          dest: [...v.dest].slice(-8), packets: v.packets, bytes: v.bytes, pps: v.pps, errors: v.errors,
          lastError: v.lastError && now - v.lastErrorAt < 30000 ? v.lastError : '', lastAgoMs: v.lastAt ? now - v.lastAt : null,
        }; }),
        universes: [...universes.entries()].sort((a, b) => a[0] - b[0]).map(([u, values]) => {
          const v = uniStats.get(u); let live = 0, sum = 0; for (const x of values) { if (x) live++; sum += x; }
          return { universe: u, routedTo: routes(u).map((n) => n.id), pps: v?.pps || 0, packets: v?.packets || 0, lastAgoMs: v?.lastAt ? now - v.lastAt : null, live, level: Math.round(sum / 5.12 / 255) };
        }),
        extra: { ...extra, syncAgoMs: extra.syncAt ? now - extra.syncAt : null, discoveryAgoMs: extra.discoveryAt ? now - extra.discoveryAt : null, pollAgoMs: extra.pollAt ? now - extra.pollAt : null },
      };
    },
    get cid() { return s.cid; },
    reopen() { boundTo = null; openSockets(); cid = Buffer.from(getSettings().cid, 'hex'); },
  };
}
