// Main + Backup: two Macs running the same show. The two bridges talk to each other ten times a second; only the one
// that is ON AIR sends to the lights. The Mac standing by follows the on-air Mac (its window is sent the on-air Mac's
// cue, piece and playhead) and takes over by itself when the on-air Mac stops answering, its window dies, or it loses
// a node that this Mac can still reach. It never hands back by itself.
import http from 'node:http';
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';

const BEAT_MS = 100;         // heartbeat, each way
const LOST_MS = 350;         // the other Mac hasn't answered for this long: it has stopped
const UI_DEAD_MS = 3000;     // the on-air Mac's window hasn't sent a frame for this long (it re-sends at least once a second)
const NODE_EVERY_MS = 400;   // how often each node is pinged
const NODE_MISSES = 3;       // missed pings before a node counts as lost
const NODE_HOLD_MS = 500;    // "they can't reach it, I can" must hold this long before switching
const COOLDOWN_MS = 5000;    // no second automatic switch inside this

export function createPeer({ getSettings, saveSettings, port, ping, nodesOf, backupDir, mediaDir, latestName, uiAgeMs, version, sendingFrom = () => false }) {
  // Can this Mac see the other one's light data on the network right now (broadcast Art-Net or sACN)? A second sign
  // that it is alive when the link between the two is down.
  const otherSending = () => { try { return !!sendingFrom(cfg().ip.split(':')[0]); } catch { return false; } };
  const cfg = () => ({ enabled: false, ip: '', role: 'main', autoStop: true, autoNode: true, ...(getSettings().peer || {}) });
  const id = Math.random().toString(36).slice(2, 10);
  // The other Mac's address; "address:port" is allowed (testing two on one computer).
  const host = () => cfg().ip.split(':')[0], hostPort = () => Number(cfg().ip.split(':')[1]) || port;
  const agent = new http.Agent({ keepAlive: true, maxSockets: 4 });
  // Until the two have spoken, nobody new goes on air next to a Mac that may already be there.
  const bootAt = Date.now();
  let onAir = false, since = 0, reason = 'starting', lastSwitchAt = 0, decided = false;
  let other = null;            // the other Mac's last beat
  let heardAt = 0;             // when it last answered (my clock)
  let everHeard = false;
  let offset = 0, rtt = null;  // their clock − mine (ms), and the round trip
  const rtts = [];
  let live = null;             // the on-air Mac's latest live state (mine if I'm on air, theirs if not)
  let showRev = '', showBody = null, otherShowSentRev = '';
  const log = [];              // { at, text }
  const note = (text) => { log.push({ at: Date.now(), text }); while (log.length > 40) log.shift(); push({ type: 'status', status: status() }); };
  const streams = new Set();
  const push = (msg) => { const data = `data: ${JSON.stringify(msg)}\n\n`; for (const r of streams) { try { r.write(data); } catch { streams.delete(r); } } };
  setInterval(() => { for (const r of streams) { try { r.write(': ping\n\n'); } catch { streams.delete(r); } } }, 15000).unref?.();

  // ---- nodes: can this Mac reach each one? ----
  const nodeState = new Map(); // id → { ok, misses, ms, name, ip }
  let nodeBusy = false;
  async function checkNodes() {
    if (nodeBusy || !cfg().enabled) return; nodeBusy = true;
    try {
      const list = nodesOf(getSettings()).filter((n) => n.enabled !== false && n.ip && n.send === 'unicast');
      for (const k of [...nodeState.keys()]) if (!list.some((n) => n.id === k)) nodeState.delete(k);
      await Promise.all(list.map(async (n) => {
        const r = await ping(n.ip, 300);
        const st = nodeState.get(n.id) || { ok: true, misses: 0, ms: null, name: n.name, ip: n.ip };
        st.name = n.name; st.ip = n.ip;
        if (r.reachable) { st.misses = 0; st.ok = true; st.ms = r.ms; } else { st.misses++; if (st.misses >= NODE_MISSES) st.ok = false; }
        nodeState.set(n.id, st);
      }));
    } finally { nodeBusy = false; }
  }
  setInterval(checkNodes, NODE_EVERY_MS).unref?.();
  const myNodes = () => Object.fromEntries([...nodeState].map(([k, v]) => [k, v.ok]));

  // ---- who is on air ----
  function setOnAir(on, why) {
    if (onAir === on) return;
    onAir = on; since = Date.now(); reason = why; lastSwitchAt = Date.now();
    note(`${on ? 'ON AIR' : 'Standing by'} — ${why}`);
    push({ type: on ? 'tookOver' : 'stoodDown', why, status: status() });
  }
  let nodeWorseSince = 0;
  function decide() {
    const c = cfg(), now = Date.now();
    if (!c.enabled) { if (!onAir) { onAir = true; since = now; reason = 'no backup set up'; } decided = true; return; }
    const heard = everHeard && now - heardAt < LOST_MS;
    if (!decided) {
      // Starting up: listen first. The other Mac already on air stays on air; otherwise the main goes on.
      if (heard && other?.onAir) { decided = true; onAir = false; since = now; reason = 'the other Mac is on air'; note('Standing by — the other Mac is on air'); return; }
      if (now - bootAt > 1500) { decided = true; if (c.role === 'main') setOnAir(true, 'main Mac started'); else { reason = heard ? 'following the main Mac' : 'waiting for the main Mac'; note(`Standing by — ${reason}`); } }
      return;
    }
    if (onAir) {
      // Two on air (a take-over, a hand-over, or the link came back): the newer claim keeps it.
      if (heard && other?.onAir && (other.since + offset * -1) > since) setOnAir(false, other.reason && /hand/i.test(other.reason) ? 'handed over' : 'the other Mac took over');
      // The link is down but the main is plainly still sending to the lights: the backup gets out of its way.
      else if (!heard && c.role === 'backup' && now - since > 1500 && otherSending()) setOnAir(false, 'the main Mac is still sending to the lights (the link between the Macs is down)');
      return;
    }
    // Standing by.
    if (!everHeard) return;
    if (now - lastSwitchAt < COOLDOWN_MS) return;
    if (!heard) { if (c.autoStop && other?.onAir && !otherSending()) setOnAir(true, `the other Mac stopped answering (${now - heardAt} ms)`); return; }
    if (!other?.onAir) return;
    if (c.autoStop && other.uiAgeMs != null && other.uiAgeMs > UI_DEAD_MS && uiAgeMs() < 1500) { setOnAir(true, 'Kinelight on the other Mac stopped sending'); return; }
    if (c.autoNode) {
      const mine = myNodes(), theirs = other.nodes || {};
      const lostThere = Object.keys(mine).filter((k) => mine[k] && theirs[k] === false);
      const lostHere = Object.keys(mine).filter((k) => !mine[k] && theirs[k] === true);
      if (lostThere.length && !lostHere.length) {
        if (!nodeWorseSince) nodeWorseSince = now;
        if (now - nodeWorseSince >= NODE_HOLD_MS) { nodeWorseSince = 0; setOnAir(true, `the other Mac lost ${lostThere.map((k) => nodeState.get(k)?.name || 'a node').join(', ')}; this Mac can reach it`); }
      } else nodeWorseSince = 0;
    }
  }

  // ---- talking to the other Mac ----
  const beat = () => ({ id, role: cfg().role, onAir, since, reason, now: Date.now(), nodes: myNodes(), uiAgeMs: uiAgeMs(), showRev, version, live: onAir ? live : null });
  function post(path, body, timeout = 300, type = 'application/json') {
    const c = cfg();
    return new Promise((resolve) => {
      if (!c.enabled || !c.ip) return resolve(null);
      const data = Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
      const req = http.request({ host: host(), port: hostPort(), path, method: 'POST', agent, timeout, headers: { 'Content-Type': type, 'Content-Length': data.length } }, (res) => {
        const chunks = []; res.on('data', (d) => chunks.push(d)); res.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null')); } catch { resolve(null); } });
      });
      req.on('timeout', () => { req.destroy(); resolve(null); }); req.on('error', () => resolve(null));
      req.end(data);
    });
  }
  function hear(b, t0, t1) {
    if (!b || b.id === id) return;
    const first = !everHeard || Date.now() - heardAt > 2000;
    other = b; heardAt = Date.now(); everHeard = true;
    if (t0 != null) {
      // Clock difference from the quickest round trips (the least delayed ones are the most honest).
      const r = t1 - t0; rtts.push({ r, off: b.now - (t0 + t1) / 2 }); while (rtts.length > 40) rtts.shift();
      const best = [...rtts].sort((x, y) => x.r - y.r).slice(0, 8); offset = best.reduce((s, x) => s + x.off, 0) / best.length; rtt = best[0].r;
    }
    if (first) note(`The other Mac is answering (${b.role}${b.onAir ? ', on air' : ''})`);
    if (!onAir && b.onAir && b.live && JSON.stringify(b.live) !== JSON.stringify(live)) { live = b.live; push({ type: 'live', live, offset }); }
    // The on-air Mac keeps the other one's show the same as its own.
    if (onAir && showBody && b.showRev !== showRev && otherShowSentRev !== showRev) { otherShowSentRev = showRev; void sendShow(); }
  }
  let beating = false;
  setInterval(async () => {
    decide();
    if (!cfg().enabled || !cfg().ip || beating) return;
    beating = true;
    try { const t0 = Date.now(); const r = await post('/peer/beat', beat(), 250); if (r) hear(r, t0, Date.now()); } finally { beating = false; }
    decide();
  }, BEAT_MS).unref?.();

  async function sendShow() {
    if (!showBody) return false;
    const r = await post('/peer/show', showBody, 15000);
    if (r?.ok) note('Show sent to the other Mac'); else otherShowSentRev = '';
    return !!r?.ok;
  }
  /** Fetch every media file the show names that this Mac doesn't have, from the other Mac (in the background). */
  let fetching = false; const mediaNote = { want: 0, have: 0, failed: 0 };
  async function fetchMedia(body) {
    if (fetching) return; fetching = true;
    try {
      const text = body.toString('utf8');
      const ids = new Set([...text.matchAll(/"mediaId":"([A-Za-z0-9_-]+)"/g)].map((m) => m[1]));
      try { const show = JSON.parse(text); for (const l of show.looks || []) if (l.photo) ids.add(`lookphoto-${l.id}`); } catch {}
      mediaNote.want = ids.size; mediaNote.have = 0; mediaNote.failed = 0;
      await fs.mkdir(mediaDir, { recursive: true });
      for (const mid of ids) {
        const file = join(mediaDir, mid);
        try { await fs.access(file); mediaNote.have++; continue; } catch {}
        const ok = await pull(mid, file);
        if (ok) mediaNote.have++; else mediaNote.failed++;
        push({ type: 'status', status: status() });
      }
      note(mediaNote.failed ? `Media: ${mediaNote.failed} file${mediaNote.failed > 1 ? 's' : ''} couldn't be copied from the other Mac` : `Media: all ${mediaNote.want} files are on this Mac`);
    } finally { fetching = false; }
  }
  function pull(mid, file) {
    const c = cfg();
    return new Promise((resolve) => {
      if (!c.ip) return resolve(false);
      const req = http.get({ host: host(), port: hostPort(), path: `/media/${encodeURIComponent(mid)}`, agent, timeout: 120000 }, async (res) => {
        if (res.statusCode !== 200) { res.resume(); return resolve(false); }
        const chunks = []; res.on('data', (d) => chunks.push(d));
        res.on('end', async () => { try { await fs.writeFile(file + '.tmp', Buffer.concat(chunks)); await fs.rename(file + '.tmp', file); await fs.writeFile(file + '.type', res.headers['content-type'] || 'application/octet-stream'); resolve(true); } catch { resolve(false); } });
        res.on('error', () => resolve(false));
      });
      req.on('timeout', () => { req.destroy(); resolve(false); }); req.on('error', () => resolve(false));
    });
  }

  function status() {
    const c = cfg(), now = Date.now();
    const heard = everHeard && now - heardAt < LOST_MS;
    return {
      enabled: c.enabled, role: c.role, ip: c.ip, autoStop: c.autoStop, autoNode: c.autoNode,
      onAir, since, reason, decided,
      other: other ? { role: other.role, onAir: other.onAir, heard, agoMs: now - heardAt, nodes: other.nodes || {}, uiAgeMs: other.uiAgeMs, showRev: other.showRev, version: other.version } : null,
      link: { heard, rttMs: rtt, clockMs: Math.round(offset * 10) / 10 }, offset,
      sameShow: !!other && !!showRev && other.showRev === showRev, sameVersion: !other || other.version === version,
      nodes: [...nodeState].map(([k, v]) => ({ id: k, name: v.name, ip: v.ip, here: v.ok, ms: v.ms, there: other?.nodes ? other.nodes[k] ?? null : null })),
      media: mediaNote, log: log.slice(-12).reverse(),
    };
  }
  const fromPeer = (req) => { const ip = String(req.socket.remoteAddress || '').replace(/^::ffff:/, ''); return !!cfg().enabled && (ip === host() || (ip === '::1' && host() === '127.0.0.1')); };

  return {
    /** Is this Mac the one sending to the lights? */
    get onAir() { return onAir; },
    /** A take-over raises sACN priority so nodes follow this Mac even while the old source is still timing out. */
    get boost() { return cfg().enabled && onAir && /took over|stopped|lost|take over/i.test(reason) ? 10 : 0; },
    /** The show was saved on this Mac: remember it, and (on air) send it to the other Mac. */
    showSaved(body) {
      // A Mac that is standing by keeps the show it was sent (its own window saving it again must not send it back).
      if (cfg().enabled && decided && !onAir && showBody) return;
      showBody = body; showRev = createHash('sha1').update(body).digest('hex').slice(0, 12);
      if (onAir && cfg().enabled && other && other.showRev !== showRev) { otherShowSentRev = showRev; void sendShow(); }
    },
    async loadSaved() { try { const b = await fs.readFile(join(backupDir, latestName)); showBody = b; showRev = createHash('sha1').update(b).digest('hex').slice(0, 12); } catch {} },
    /** Requests under /peer/. Returns true when handled. */
    async handle(req, res, { json, readBody, isLocal }) {
      const url = req.url.split('?')[0];
      if (!url.startsWith('/peer/')) return false;
      // --- from the other Mac ---
      if (url === '/peer/beat' && req.method === 'POST') {
        if (!fromPeer(req)) { json(res, 403, { error: 'Not the paired Mac' }); return true; }
        let b = null; try { b = JSON.parse((await readBody(req)).toString('utf8')); } catch {}
        hear(b, null, null); decide();
        json(res, 200, beat()); return true;
      }
      if (url === '/peer/live-in' && req.method === 'POST') {
        if (!fromPeer(req)) { json(res, 403, {}); return true; }
        try { const b = JSON.parse((await readBody(req)).toString('utf8')); if (!onAir) { live = b; push({ type: 'live', live, offset }); } } catch {}
        json(res, 200, { ok: true }); return true;
      }
      if (url === '/peer/show' && req.method === 'POST') {
        if (!fromPeer(req)) { json(res, 403, {}); return true; }
        if (onAir) { json(res, 409, { error: 'This Mac is on air' }); return true; }
        const body = await readBody(req);
        try { const show = JSON.parse(body.toString('utf8')); if (!show || !Array.isArray(show.fixtures)) throw new Error('not a show'); } catch { json(res, 400, { error: 'Not a show' }); return true; }
        showBody = body; showRev = createHash('sha1').update(body).digest('hex').slice(0, 12);
        try { await fs.mkdir(backupDir, { recursive: true }); await fs.writeFile(join(backupDir, '.peer-show.tmp'), body); await fs.rename(join(backupDir, '.peer-show.tmp'), join(backupDir, latestName)); } catch {}
        push({ type: 'show', rev: showRev });
        void fetchMedia(body);
        json(res, 200, { ok: true, rev: showRev }); return true;
      }
      // --- from this Mac's own window ---
      if (!isLocal(req)) { json(res, 403, { error: 'Only from this Mac' }); return true; }
      if (url === '/peer/events' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'Access-Control-Allow-Origin': '*' });
        res.write(`data: ${JSON.stringify({ type: 'status', status: status() })}\n\n`);
        if (!onAir && live) res.write(`data: ${JSON.stringify({ type: 'live', live, offset })}\n\n`);
        streams.add(res); req.on('close', () => streams.delete(res)); return true;
      }
      if (url === '/peer/status' && req.method === 'GET') { json(res, 200, status()); return true; }
      if (url === '/peer/show' && req.method === 'GET') {
        if (!showBody) { json(res, 404, { error: 'No show' }); return true; }
        res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }); res.end(showBody); return true;
      }
      if (url === '/peer/live' && req.method === 'POST') {
        try { const b = JSON.parse((await readBody(req)).toString('utf8')); if (onAir) { live = b; void post('/peer/live-in', b, 250); } } catch {}
        json(res, 200, { ok: true, onAir }); return true;
      }
      if (url === '/peer/settings' && req.method === 'POST') {
        let b = {}; try { b = JSON.parse((await readBody(req)).toString('utf8')); } catch {}
        const s = getSettings(), next = { ...cfg() };
        if (typeof b.enabled === 'boolean') next.enabled = b.enabled;
        if (typeof b.ip === 'string') next.ip = b.ip.trim();
        if (b.role === 'main' || b.role === 'backup') next.role = b.role;
        if (typeof b.autoStop === 'boolean') next.autoStop = b.autoStop;
        if (typeof b.autoNode === 'boolean') next.autoNode = b.autoNode;
        const changed = next.enabled !== cfg().enabled || next.ip !== cfg().ip;
        s.peer = next; await saveSettings(s);
        if (changed) { everHeard = false; other = null; rtts.length = 0; if (!next.enabled) { onAir = true; since = Date.now(); reason = 'no backup set up'; } note(next.enabled ? `Main + Backup switched on — looking for ${next.ip || 'the other Mac'}` : 'Main + Backup switched off'); }
        json(res, 200, status()); return true;
      }
      if (url === '/peer/take' && req.method === 'POST') { setOnAir(true, 'take over pressed'); json(res, 200, status()); return true; }
      if (url === '/peer/hand' && req.method === 'POST') {
        // Hand over: the other Mac goes on air first; this one stands down when it hears it.
        if (!everHeard || Date.now() - heardAt > LOST_MS) { json(res, 409, { error: 'The other Mac is not answering' }); return true; }
        const r = await post('/peer/claim', {}, 500);
        json(res, r?.ok ? 200 : 409, r?.ok ? status() : { error: 'The other Mac did not take it' }); return true;
      }
      if (url === '/peer/send-show' && req.method === 'POST') { const ok = onAir && (await sendShow()); json(res, ok ? 200 : 409, { ok }); return true; }
      json(res, 404, {}); return true;
    },
    /** The other Mac asks this one to go on air (its "Hand over" button). */
    async handlePeerOnly(req, res, { json }) {
      if (req.url.split('?')[0] !== '/peer/claim' || req.method !== 'POST') return false;
      if (!fromPeer(req)) { json(res, 403, {}); return true; }
      setOnAir(true, 'handed over by the other Mac'); json(res, 200, { ok: true }); return true;
    },
    status,
  };
}
