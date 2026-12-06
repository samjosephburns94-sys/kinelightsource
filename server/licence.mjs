// Account & licence: links this Mac to a Kinelight account on the website (kinelight.brnzy.co.uk, on Vercel),
// keeps the device token and the signed licence file on this Mac, and checks the file's Ed25519 signature itself,
// so it works offline. A licence problem never stops light output — it only decides which paid extras are on.
//
// The website's side (see the Show Control project doc "kinelight-website"):
//   GET  {site}/link?callback=…&state=…&machine=…&name=…&role=show|edit  → signs in, asks main or backup, sends the
//        device token back: {callback}?token=klt_…&state=…        (or shows the token to paste into Kinelight)
//   POST {site}/api/licence/refresh   Authorization: Bearer klt_…   { machine, name, role, app }
//        → { status, licence: signed file, account: subscription + both Macs (display only), policy }
//   POST {site}/api/licence/role      Authorization: Bearer klt_…   { role: show|edit }  → same answer, roles swapped
//   Roles: 'show' = the main Mac, 'edit' = the backup Mac (the website decides whether the backup sends light).
//   (activation codes are typed on the website itself — it needs the account's sign-in, not the Mac's token)
//   GET  {site}/api/licence/public-key  → { alg: 'Ed25519', raw, pem }
// The licence file is { format: 'kinelight-licence/1', payload: base64url JSON, sig: base64url Ed25519 of the payload text }.
import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { homedir, hostname, networkInterfaces } from 'node:os';
import { join } from 'node:path';

const DEFAULT_SITE = process.env.KINELIGHT_SITE || 'https://kinelight.brnzy.co.uk';
/** Addresses earlier builds saved as the website; moved to the live one on load. */
const OLD_SITES = ['https://kinelight.burnsy.co.uk', 'https://kinelight-brnzy.vercel.app'];
/** The website's licence public key (from kinelight.brnzy.co.uk/api/licence/public-key — safe to share). Built in, so
 * only licences signed by the real website are trusted, whatever address is typed into Advanced. */
const BUILT_IN_KEY = process.env.KINELIGHT_LICENCE_PUBLIC_KEY || 'sixpaRxVY9LceDcsN5raFzX/28caDE1vDbGroTCntt0=';
/** While Kinelight is open it checks in every 30 s, so a sign-out, a main/backup swap or a policy change made on the
 * website lands here within half a minute — and the website shows this Mac as online. */
const REFRESH_EVERY = 30 * 1000;

export function createLicence({ appVersion = '0.1.0', port = 8787 } = {}) {
  const dir = join(homedir(), 'Library/Application Support/Kinelight');
  const file = join(dir, 'account.json');
  let st = { site: DEFAULT_SITE, role: 'show', machineName: '', token: '', publicKey: BUILT_IN_KEY, raw: null, lastRefresh: 0, lastError: '', policy: null, account: null, fileStatus: '' };
  let moved = null; // { name, role, at } — the other Mac, after a main/backup swap from here
  let pending = null; // { state, at }
  let loaded = false, ready = false;
  const load = async () => { if (loaded) return; loaded = true; try { st = { ...st, ...JSON.parse(await fs.readFile(file, 'utf8')) }; } catch { /* first run */ } if (BUILT_IN_KEY) st.publicKey = BUILT_IN_KEY; if (OLD_SITES.includes(String(st.site).replace(/\/+$/, ''))) st.site = DEFAULT_SITE; ready = true; };
  const save = async () => { try { await fs.mkdir(dir, { recursive: true }); await fs.writeFile(file, JSON.stringify(st, null, 2), { mode: 0o600 }); } catch { /* read-only */ } };

  /** A stable id for this Mac: its name and network hardware, hashed (nothing personal leaves the Mac). */
  const machineId = (() => {
    const macs = Object.values(networkInterfaces()).flat().filter((i) => i && !i.internal && i.mac && i.mac !== '00:00:00:00:00:00').map((i) => i.mac).sort();
    return 'mac_' + createHash('sha256').update(`kinelight|${macs[0] || ''}|${hostname()}`).digest('hex').slice(0, 24);
  })();
  const macName = () => st.machineName || hostname().replace(/\.local$/, '');
  const site = () => String(st.site || DEFAULT_SITE).replace(/\/+$/, '');

  // ---------- the signed file ----------
  const keyObject = (k) => {
    if (!k) return null;
    try {
      const s = String(k).trim();
      if (s.includes('BEGIN')) return createPublicKey(s);
      const b = Buffer.from(s.replace(/^ed25519:/, ''), /^[0-9a-f]{64}$/i.test(s) ? 'hex' : 'base64');
      // A raw 32-byte Ed25519 key → SPKI DER.
      if (b.length === 32) return createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), b]), format: 'der', type: 'spki' });
      return createPublicKey({ key: b, format: 'der', type: 'spki' });
    } catch { return null; }
  };
  /**
   * Read a licence file in the shapes the website might send: { payload: "<base64 or JSON text>", signature } or
   * { licence | data: {...}, signature | sig } (signature over the exact JSON text). Returns the claims if it checks out.
   */
  let memo = { raw: null, key: '', out: null };
  function check(raw) {
    if (raw && memo.raw === raw && memo.key === st.publicKey) return memo.out;
    const out = check1(raw); memo = { raw, key: st.publicKey, out }; return out;
  }
  function check1(raw) {
    if (!raw || typeof raw !== 'object') return { ok: false, why: 'No licence yet' };
    const sigText = raw.signature || raw.sig; if (!sigText) return { ok: false, why: 'The licence has no signature' };
    const key = keyObject(st.publicKey); if (!key) return { ok: false, why: 'No key to check the licence with' };
    const sig = Buffer.from(String(sigText).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    const tries = [];
    if (typeof raw.payload === 'string') {
      tries.push(raw.payload);
      try { const t = Buffer.from(raw.payload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'); if (t.trim().startsWith('{')) tries.push(t); } catch { /* not base64 */ }
    }
    const body = raw.licence || raw.data || raw.claims;
    if (body && typeof body === 'object') tries.push(JSON.stringify(body));
    for (const text of tries) {
      let good = false; try { good = verify(null, Buffer.from(text, 'utf8'), key, sig); } catch { good = false; }
      if (!good) continue;
      let claims = body && typeof body === 'object' && text === JSON.stringify(body) ? body : null;
      if (!claims) { try { claims = JSON.parse(text.trim().startsWith('{') ? text : Buffer.from(text, 'base64').toString('utf8')); } catch { claims = null; } }
      if (!claims) return { ok: false, why: 'The licence could not be read' };
      if (claims.machine && claims.machine !== machineId) return { ok: false, why: 'This licence is for a different Mac' };
      return { ok: true, claims };
    }
    return { ok: false, why: 'The licence signature does not match — it may have been changed' };
  }

  // ---------- talking to the website ----------
  async function call(path, body) {
    const r = await fetch(`${site()}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${st.token}` }, body: JSON.stringify({ machine: machineId, name: macName(), role: st.role, app: appVersion, ...body }), signal: AbortSignal.timeout(12000) });
    let v = null; try { v = await r.json(); } catch { v = null; }
    if (!r.ok) throw new Error((v && (v.error || v.message)) || `The website said ${r.status}`);
    return v;
  }
  async function ensureKey() {
    if (st.publicKey) return;
    const r = await fetch(`${site()}/api/licence/public-key`, { signal: AbortSignal.timeout(10000) });
    const t = await r.text(); let k = t;
    try { const j = JSON.parse(t); k = j.publicKey || j.key || j.pem || j.spki || t; } catch { /* plain text */ }
    if (!keyObject(k)) throw new Error('The website did not give a usable public key');
    st.publicKey = String(k).trim();
  }
  // POST /api/licence/refresh answers { status, licence: { format, payload, sig } }.
  const fileFrom = (v) => (v && typeof v.licence === 'object' && v.licence ? v.licence : v && (v.file || v.licenceFile)) || v;
  /**
   * The website's rules for the app (Admin → Sign-in in the app): whether a Mac must be signed in to use Kinelight,
   * and a message to show. Read every minute, signed in or not; offline, the last answer stands.
   */
  async function policy() {
    await load();
    try {
      const r = await fetch(`${site()}/api/app/policy`, { headers: { 'User-Agent': `Kinelight/${appVersion}` }, signal: AbortSignal.timeout(8000) });
      if (!r.ok) return;
      const j = await r.json();
      const next = { requireSignIn: j?.requireSignIn === true, message: String(j?.message || '').slice(0, 300) };
      const changed = !st.policy || st.policy.requireSignIn !== next.requireSignIn || st.policy.message !== next.message;
      st.policy = { ...next, at: Date.now() };
      if (changed) await save();
    } catch { /* offline — keep the last policy */ }
  }
  /** Takes in an answer from /api/licence/refresh or /api/licence/role: the signed file, plus account and policy. */
  function take(v) {
    const raw = fileFrom(v);
    const c = check(raw);
    if (!c.ok) throw new Error(c.why);
    st.raw = raw; st.lastRefresh = Date.now(); st.lastError = '';
    if (c.claims?.role === 'show' || c.claims?.role === 'edit') st.role = c.claims.role;
    if (v && typeof v === 'object') {
      if (typeof v.status === 'string') st.fileStatus = v.status;
      if ('account' in v) st.account = v.account && typeof v.account === 'object' ? v.account : null;
      if (v.policy && typeof v.policy === 'object') st.policy = { requireSignIn: v.policy.requireSignIn === true, message: String(v.policy.message || '').slice(0, 300), at: Date.now() };
    }
  }
  async function refresh() {
    await load();
    if (!st.token) { await policy(); return status(); }
    try {
      await ensureKey();
      take(await call('/api/licence/refresh', {}));
    } catch (e) {
      st.lastError = e instanceof Error ? (e.name === 'TimeoutError' ? 'The website did not answer (offline?)' : e.message) : String(e);
      await policy();
    }
    await save();
    return status();
  }
  /** Main or backup, from Settings → Account. The website swaps the two Macs if the other one had that role. */
  async function setRole(role) {
    await load();
    if (role !== 'show' && role !== 'edit') throw new Error('Choose main or backup');
    if (!st.token) { st.role = role; await save(); return status(); }
    await ensureKey();
    const v = await call('/api/licence/role', { role });
    take(v);
    moved = v && v.moved && v.moved.name ? { name: String(v.moved.name), role: v.moved.role === 'edit' ? 'edit' : 'show', at: Date.now() } : null;
    await save();
    return status();
  }
  async function activate(code) {
    await load();
    if (!st.token) throw new Error('Link this Mac to your account first');
    await ensureKey();
    const raw = fileFrom(await call('/api/licence/activate', { code: String(code || '').trim().toUpperCase() }));
    const c = check(raw); if (!c.ok) throw new Error(c.why);
    st.raw = raw; st.lastRefresh = Date.now(); st.lastError = ''; await save();
    return status();
  }

  // ---------- what the app shows ----------
  function status() {
    const c = st.raw ? check(st.raw) : { ok: false, why: '' };
    const claims = c.ok ? c.claims : null;
    const now = Date.now();
    const refreshBy = claims?.refreshBy ? Date.parse(claims.refreshBy) : null;
    const expires = claims?.expires ? Date.parse(claims.expires) : null;
    const locked = !!claims && (claims.locked === true || ['locked', 'revoked', 'removed', 'expired', 'missing'].includes(claims.status));
    const expired = !!expires && now > expires;
    const stale = !!refreshBy && now > refreshBy;
    return {
      site: site(), machine: machineId, machineName: claims?.machineName || macName(), role: claims?.role === 'edit' || claims?.role === 'show' ? claims.role : st.role, linked: !!st.token,
      valid: !!claims && !locked && !expired,
      // Paid extras stay on while the file is fresh (15 days offline); core show control never locks.
      features: claims && !locked && !expired && !stale ? (claims.features || []) : ['core'],
      plan: claims?.planName || (claims?.plan ? String(claims.plan).replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).replace(/^(?!Kinelight)/, 'Kinelight ').replace(/^Kinelight Kinelight$/, 'Kinelight').replace(/Kinelight Core$/, 'Kinelight') : null), user: claims?.user || claims?.email || null,
      output: claims ? claims.output !== false : true,
      refreshBy: claims?.refreshBy || null, expires: claims?.expires || null, issued: claims?.issued || null,
      stale, locked, expired, lastRefresh: st.lastRefresh || null,
      problem: st.raw && !c.ok ? c.why : st.lastError || '',
      pending: !!pending && now - pending.at < 15 * 60000,
      // Website switch: when on, a Mac that isn't signed in to a live licence shows the sign-in screen.
      requireSignIn: !!st.policy?.requireSignIn, policyMessage: st.policy?.message || '', policyAt: st.policy?.at || null,
      // The subscription and both Macs as the website last described them (shown in Settings → Account).
      account: st.token ? st.account : null, fileStatus: st.token ? st.fileStatus : '',
      moved: moved && now - moved.at < 60000 ? { name: moved.name, role: moved.role } : null,
    };
  }
  // Check in quietly on start, then every 30 s: the licence (with the policy and account) while linked, else the policy.
  setTimeout(() => { void refresh(); }, 3000).unref?.();
  setInterval(() => { void refresh(); }, REFRESH_EVERY).unref?.();

  const page = (title, text) => `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="margin:0;height:100vh;display:grid;place-items:center;background:#000;color:#f2f2f2;font:16px -apple-system,system-ui,sans-serif"><div style="text-align:center;max-width:420px;padding:24px"><div style="font-size:42px;margin-bottom:12px">${title.startsWith('Linked') ? '✓' : '!'}</div><h1 style="font-size:22px;margin:0 0 8px">${title}</h1><p style="color:#9a9a9a;line-height:1.5">${text}</p></div></body>`;
  void load();
  return {
    /** Is a part of Kinelight on for this Mac's plan? Control & patching always; paid extras need a live subscription. */
    featureAllowed(key) { if (key === 'core') return true; if (!loaded) return true; if (!st.token || !st.raw) return false; const s = status(); return s.valid && s.features.includes(key); },
    /** What this Mac is signed in to: 'loading' (file not read yet), 'none', 'demo' (Control page only, no light output) or 'paid'. */
    planState() { if (!ready) return 'loading'; if (!st.token || !st.raw) return 'none'; const s = status(); if (!s.valid) return 'none'; return s.features.includes('demo') ? 'demo' : 'paid'; },
    /** False on a backup Mac when the website says backups are edit-only (its signed licence says no output). */
    outputAllowed() { if (!loaded || !st.raw || !st.token) return true; const s = status(); return !(s.valid && s.output === false); },
    async handle(req, res, url, readJson) {
      await load();
      const send = (code, v) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' }); res.end(JSON.stringify(v)); };
      const p = url.pathname;
      try {
        if (p === '/licence' && req.method === 'GET') return send(200, status());
        if (p === '/licence/link' && req.method === 'POST') {
          const b = await readJson();
          if (b.site) st.site = String(b.site).replace(/\/+$/, '');
          if (b.role === 'show' || b.role === 'edit') st.role = b.role;
          if (typeof b.name === 'string' && b.name.trim()) st.machineName = b.name.trim().slice(0, 60);
          pending = { state: randomBytes(16).toString('hex'), at: Date.now() }; await save();
          const cb = `http://127.0.0.1:${port}/licence/callback`;
          const q = new URLSearchParams({ callback: cb, state: pending.state, machine: machineId, name: macName(), role: st.role, app: appVersion });
          return send(200, { url: `${site()}/link?${q}`, state: pending.state });
        }
        if (p === '/licence/callback' && req.method === 'GET') {
          const token = url.searchParams.get('token') || '', state = url.searchParams.get('state') || '';
          const ok = pending && state === pending.state && Date.now() - pending.at < 15 * 60000 && /^klt_[A-Za-z0-9_-]{8,}$/.test(token);
          res.writeHead(ok ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8' });
          if (!ok) return res.end(page('That link didn’t work', 'Go back to Kinelight and press “Sign in” again.'));
          st.token = token; pending = null; await save(); await refresh();
          return res.end(page('Linked — you can close this tab', `${macName()} is linked as your ${st.role === 'edit' ? 'backup' : 'main'} Mac. Go back to Kinelight.`));
        }
        if (p === '/licence/token' && req.method === 'POST') {
          const b = await readJson(); const token = String(b.token || '').trim();
          if (!/^klt_[A-Za-z0-9_-]{8,}$/.test(token)) return send(400, { error: 'That doesn’t look like a link code (it starts klt_)' });
          st.token = token; pending = null; await save();
          return send(200, await refresh());
        }
        if (p === '/licence/refresh' && req.method === 'POST') return send(200, await refresh());
        if (p === '/licence/role' && req.method === 'POST') { const b = await readJson(); return send(200, await setRole(b.role)); }
        if (p === '/licence/feedback' && req.method === 'POST') {
          const b = await readJson();
          if (!st.token) return send(400, { error: 'Sign in first, so we know who it’s from' });
          const title = String(b.title || '').trim().slice(0, 200); if (!title) return send(400, { error: 'Give it a short title' });
          await call('/api/feedback', { kind: b.kind === 'problem' ? 'problem' : 'feature', title, body: String(b.body || '').slice(0, 10000), appVersion });
          return send(200, { ok: true });
        }
        if (p === '/licence/activate' && req.method === 'POST') { const b = await readJson(); return send(200, await activate(b.code)); }
        if (p === '/licence/settings' && req.method === 'POST') {
          const b = await readJson();
          if (b.site) st.site = String(b.site).replace(/\/+$/, '');
          if (b.role === 'show' || b.role === 'edit') st.role = b.role;
          if (typeof b.name === 'string') st.machineName = b.name.trim().slice(0, 60);
          await save(); return send(200, st.token ? await refresh() : status());
        }
        if (p === '/licence/unlink' && req.method === 'POST') { st = { ...st, token: '', raw: null, lastRefresh: 0, lastError: '', account: null, fileStatus: '' }; if (!BUILT_IN_KEY) st.publicKey = ''; await save(); return send(200, status()); }
      } catch (e) { return send(400, { error: e instanceof Error ? e.message : String(e), status: status() }); }
      return false;
    },
  };
}
