// Phone remote and OSC: the phone page (served at /remote) and OSC messages put commands in a queue; the Kinelight
// window that's driving the lights picks them up and posts back what the phone should show.
import { createSocket } from 'node:dgram';

export function createRemote({ getSettings }) {
  let state = null, stateAt = 0, nextId = 1;
  const queue = []; // { id, at, from, cmd }
  // Live push to the iPad and phone pages (server-sent events), so they don't wait for their next poll.
  const streams = new Set();
  let lastPushed = '';
  const push2 = (st) => { if (!streams.size) return; const data = JSON.stringify({ state: st, ageMs: 0 }); if (data === lastPushed) return; lastPushed = data; for (const r of streams) { try { r.write(`data: ${data}\n\n`); } catch { streams.delete(r); } } };
  setInterval(() => { for (const r of streams) { try { r.write(': ping\n\n'); } catch { streams.delete(r); } } }, 15000).unref?.();
  // ---- counters and a short log for the Network monitor ----
  const fmt = (v) => (typeof v === 'number' && !Number.isInteger(v) ? String(Math.round(v * 1000) / 1000) : String(v));
  const log = []; // { at, dir: 'in'|'out', via: 'phone'|'osc', from, text }
  const note = (e) => { log.push({ at: Date.now(), ...e }); while (log.length > 60) log.shift(); };
  const phones = new Map(); // ip → { lastSeen, polls, commands, lastCmd, ua }
  const counts = { oscIn: 0, oscInUsed: 0, oscOut: 0, phoneCmds: 0 };
  const cmdText = (c) => c.type + (c.action ? ' ' + c.action : '') + (c.value != null ? ` ${Math.round(c.value * 100)}%` : '') + (c.index != null ? ` #${c.index}` : '') + (c.number != null ? ` ${c.number}` : '') + (c.on != null ? (c.on ? ' on' : ' off') : '');
  const push = (cmd, from) => { queue.push({ id: nextId++, at: Date.now(), from, cmd }); while (queue.length > 200) queue.shift(); };
  const ipOf = (req) => String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  const seen = (req) => { const ip = ipOf(req); const p = phones.get(ip) || { lastSeen: 0, polls: 0, commands: 0, lastCmd: '', ua: '' }; p.lastSeen = Date.now(); p.polls++; const ua = String(req.headers['user-agent'] || ''), ref = String(req.headers.referer || '') + ' ' + String(req.url || ''); const kind = ua.match(/iPhone|iPad|Android|Windows/)?.[0] || (/Macintosh/.test(ua) ? (/\/ipad/.test(ref) ? 'iPad' : 'Mac') : ''); if (kind && !(p.ua === 'iPad' && kind === 'Mac')) p.ua = kind; if (!p.ua) p.ua = 'browser'; p.on = String(req.socket.localAddress || '').replace(/^::ffff:/, ''); phones.set(ip, p); return p; };
  let lastOsc = null, osc = null, oscPort = 0;

  // ---- OSC (UDP) ----
  const str = (b, at) => { let e = at; while (e < b.length && b[e]) e++; return [b.toString('utf8', at, e), (e + 4) & ~3]; };
  function parse(b, out) {
    if (b.toString('ascii', 0, 7) === '#bundle') { let at = 16; while (at + 4 <= b.length) { const n = b.readInt32BE(at); parse(b.subarray(at + 4, at + 4 + n), out); at += 4 + n; } return; }
    let [address, at] = str(b, 0); let tags = ',';
    if (at < b.length && b[at] === 0x2c) [tags, at] = str(b, at);
    const args = [];
    for (const t of tags.slice(1)) {
      if (t === 'f') { args.push(b.readFloatBE(at)); at += 4; } else if (t === 'i') { args.push(b.readInt32BE(at)); at += 4; }
      else if (t === 's') { const [v, n] = str(b, at); args.push(v); at = n; } else if (t === 'T') args.push(1); else if (t === 'F') args.push(0);
    }
    out.push({ address, args });
  }
  /** OSC address → Kinelight command. */
  function fromOsc({ address, args }) {
    const a = address.toLowerCase().replace(/\/+$/, '').replace(/^\/lumen(?=\/|$)/, '/kinelight'), v = args[0];
    const num = typeof v === 'number' ? v : v != null ? Number(v) : null;
    const m = a.match(/^\/kinelight\/(group|look|cue)\/(\d+(?:\.\d+)?)$/);
    if (a === '/kinelight/go') return num === 0 ? null : { type: 'go' }; // ignore button release
    if (a === '/kinelight/back') return num === 0 ? null : { type: 'back' };
    if (a === '/kinelight/tap') return num === 0 ? null : { type: 'tap' };
    if (a === '/kinelight/blackout') return { type: 'blackout', on: num == null ? undefined : num > 0.5 };
    if (a === '/kinelight/master') return num == null ? null : { type: 'master', value: num > 1 ? num / 100 : num };
    if (m && m[1] === 'group') return num == null ? null : { type: 'group', index: Number(m[2]), value: num > 1 ? num / 100 : num };
    if (m && m[1] === 'look') return num === 0 ? null : { type: 'look', index: Number(m[2]) };
    if (m && m[1] === 'cue') return { type: 'cueNumber', number: Number(m[2]) };
    if (a === '/kinelight/cue' && num != null) return { type: 'cueNumber', number: num };
    return null;
  }
  function openOsc() {
    const s = getSettings(), want = s.oscEnabled === false ? 0 : Number(s.oscPort) || 8000;
    if (want === oscPort) return;
    try { osc?.close(); } catch {}
    osc = null; oscPort = want;
    if (!want) return;
    osc = createSocket({ type: 'udp4', reuseAddr: true });
    osc.on('error', () => {});
    osc.on('message', (b, r) => {
      const msgs = []; try { parse(b, msgs); } catch { return; }
      for (const m of msgs) { const cmd = fromOsc(m); lastOsc = { address: m.address, args: m.args.map((v) => (typeof v === 'number' ? Number(fmt(v)) : v)), from: r.address, at: Date.now(), used: !!cmd }; counts.oscIn++; if (cmd) { counts.oscInUsed++; push(cmd, `osc ${r.address}`); } note({ dir: 'in', via: 'osc', from: r.address, text: `${m.address} ${m.args.map(fmt).join(' ')}`.trim() + (cmd ? '' : '  (not a Kinelight address)') }); }
    });
    osc.bind(want);
  }
  openOsc();
  setInterval(openOsc, 2000);

  const pinOk = (req) => { const pin = String(getSettings().remotePin || ''); return !pin || req.headers['x-lumen-pin'] === pin; };
  // ---- OSC out: tell QLab / a video server / another console what Kinelight just did ----
  const out = createSocket('udp4'); out.on('error', () => {});
  const oscStr = (v) => { const b = Buffer.from(String(v) + '\0'); return Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]); };
  function sendOsc(address, args) {
    const s = getSettings(); if (!s.oscOutHost) return;
    const tags = ',' + args.map((a) => (typeof a === 'number' ? 'f' : 's')).join('');
    const parts = [oscStr(address), oscStr(tags), ...args.map((a) => { if (typeof a !== 'number') return oscStr(a); const b = Buffer.alloc(4); b.writeFloatBE(a); return b; })];
    try { out.send(Buffer.concat(parts), Number(s.oscOutPort) || 53000, s.oscOutHost); lastOut = { address, args, at: Date.now() }; counts.oscOut++; note({ dir: 'out', via: 'osc', from: `${s.oscOutHost}:${Number(s.oscOutPort) || 53000}`, text: `${address} ${args.map(fmt).join(' ')}` }); } catch {}
  }
  let lastOut = null, prev = { current: undefined, blackout: undefined };
  function announce(st) {
    if (!st) return;
    const cue = st.cues?.find((c) => c.id === st.current);
    if (prev.current !== undefined && st.current !== prev.current && cue) sendOsc('/kinelight/cue/fired', [cue.number, cue.name || cue.piece || '']);
    if (prev.blackout !== undefined && st.blackout !== prev.blackout) sendOsc('/kinelight/blackout', [st.blackout ? 1 : 0]);
    prev = { current: st.current, blackout: st.blackout };
  }

  return {
    /** Restart the remote: every iPad and phone is dropped and reconnects by itself; nothing else is touched. */
    restart() { for (const r of streams) { try { r.end(); } catch {} } streams.clear(); lastPushed = ''; phones.clear(); queue.length = 0; note({ dir: 'out', via: 'phone', from: 'this Mac', text: 'remote restarted' }); },
    /** The Kinelight window: post what to show on the phone, get the commands since `after`. */
    sync(body) {
      if (body?.state) { state = body.state; stateAt = Date.now(); announce(state); push2(state); }
      const after = Number(body?.after) || 0;
      const now = Date.now(), remotes = streams.size + [...phones.values()].filter((p) => now - p.lastSeen < 5000).length;
      return { commands: queue.filter((c) => c.id > after), last: nextId - 1, remotes };
    },
    phoneState(req) {
      if (getSettings().remoteEnabled === false) return { status: 403, body: { error: 'The phone remote is switched off in Kinelight (Settings › Phone remote)' } };
      const ph = seen(req);
      if (!pinOk(req)) { ph.pinWrong = true; return { status: 401, body: { error: 'PIN needed', pin: true } }; }
      ph.pinWrong = false;
      return { status: 200, body: { state, ageMs: stateAt ? Date.now() - stateAt : null } };
    },
    /** GET /remote/events?pin=…: a stream of what the phone / iPad should show, sent the moment it changes. */
    events(req, res) {
      const s = getSettings(), pin = String(s.remotePin || ''), given = new URL(req.url, 'http://x').searchParams.get('pin') || '';
      if (s.remoteEnabled === false) { res.writeHead(403, { 'Content-Type': 'text/plain' }); return res.end('off'); }
      if (pin && given !== pin) { res.writeHead(401, { 'Content-Type': 'text/plain' }); return res.end('pin'); }
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write('retry: 1000\n\n');
      if (state) res.write(`data: ${JSON.stringify({ state, ageMs: Date.now() - stateAt })}\n\n`);
      streams.add(res); seen(req);
      req.on('close', () => streams.delete(res));
    },
    phoneCommand(req, cmd) {
      if (getSettings().remoteEnabled === false) return { status: 403, body: { error: 'Phone remote is off' } };
      if (!pinOk(req)) return { status: 401, body: { error: 'Wrong PIN', pin: true } };
      const ok = cmd && ['attr', 'attrHome', 'remoteView', 'busk', 'stageSelect', 'stageAim', 'go', 'back', 'blackout', 'master', 'group', 'look', 'goto', 'step', 'runPiece', 'pause', 'panic', 'lightsBack', 'timerEnd', 'backLine', 'standby', 'houseZone', 'housePreset', 'tap', 'cueNumber', 'select', 'nudge', 'highlight', 'level', 'seek', 'play', 'pause', 'load', 'eventMove', 'eventDelete', 'eventAdd', 'cueFade', 'cueStack', 'recordCueAt', 'sound', 'screen', 'sfxHold', 'pyroFire', 'fxStop', 'trackAmount', 'flash', 'color', 'recordCue', 'recordLook', 'clear', 'stepLight', 'pattern', 'beam', 'updateCue'].includes(cmd.type);
      if (!ok) return { status: 400, body: { error: 'Unknown command' } };
      push(cmd, `phone ${ipOf(req)}`);
      const ph = seen(req); ph.commands++; ph.lastCmd = cmdText(cmd); counts.phoneCmds++;
      note({ dir: 'in', via: 'phone', from: ipOf(req), text: cmdText(cmd) });
      return { status: 200, body: { ok: true } };
    },
    report() { return { osc: { port: oscPort, last: lastOsc, lastOut }, phoneConnected: stateAt ? Date.now() - stateAt < 3000 : false }; },
    monitor() {
      const now = Date.now(), s = getSettings();
      return {
        phoneEnabled: s.remoteEnabled !== false, pin: !!s.remotePin,
        phones: [...phones.entries()].filter(([, p]) => now - p.lastSeen < 10 * 60000).map(([ip, p]) => ({ ip, device: p.ua, on: p.on || '', agoMs: now - p.lastSeen, commands: p.commands, lastCmd: p.lastCmd, pinWrong: !!p.pinWrong })).sort((a, b) => a.agoMs - b.agoMs),
        osc: { listening: !!osc, port: oscPort, outHost: s.oscOutHost || '', outPort: Number(s.oscOutPort) || 53000, in: counts.oscIn, inUsed: counts.oscInUsed, out: counts.oscOut, lastIn: lastOsc && { ...lastOsc, agoMs: now - lastOsc.at }, lastOut: lastOut && { ...lastOut, agoMs: now - lastOut.at } },
        phoneCmds: counts.phoneCmds, stateAgoMs: stateAt ? now - stateAt : null,
        log: log.slice(-40).reverse().map((e) => ({ ...e, agoMs: now - e.at })),
      };
    },
  };
}
