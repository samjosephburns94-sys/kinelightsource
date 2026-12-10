// Bottle shows: the bookings the bottle girls make on their phones (/bottle), the base shows they can pick from, the
// module's password, and the state of the show that's on. The Kinelight window on this Mac does the running (it owns
// the lights): it reads /bottle/state, acts on Standby / GO / Complete, and posts back what it's doing (/bottle/run).
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const DEFAULTS = {
  /** scrypt hash of the module's password ("salt:hash", hex); empty = not set yet (set it on the Mac). */
  password: '',
  /** Standby: the club fades down to this level (0..1 of the grand master) over standbyFade seconds. */
  standbyLevel: 0.3, standbyFade: 5,
  /** GO: the lights fade to off over this, then the bottle show starts. */
  goFade: 2,
  /** End of the show: the lights fade to black over this. */
  endFade: 2,
  /** After the end, the lights go back to the operator after this many seconds (at most 30), or on Complete. */
  handBack: 20, handBackFade: 5,
  /** A booking flashes red this many minutes before it's due. */
  dueWarn: 10,
  /** The look a custom show's lights fire (a phone booking has none of its own); null = no look, just the screen. */
  customLookId: null,
  /** Spotify search (Web API, client credentials) — from developer.spotify.com. Without them, paste a link. */
  spotifyClientId: '', spotifySecret: '',
};
const STATUSES = new Set(['scheduled', 'standby', 'go', 'running', 'ended', 'complete', 'cancelled']);
const str = (v, n = 200) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const hash = (pw) => { const salt = randomBytes(16); return `${salt.toString('hex')}:${scryptSync(pw, salt, 32).toString('hex')}`; };
const check = (pw, stored) => {
  const [s, h] = String(stored || '').split(':'); if (!s || !h) return false;
  const a = scryptSync(String(pw || ''), Buffer.from(s, 'hex'), 32), b = Buffer.from(h, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
};
const HEX = /^#[0-9a-f]{6}$/i;
const SPOTIFY_TRACK = /^spotify:track:[A-Za-z0-9]+$/;

/** A booking as sent by a phone or the Mac, cleaned: only the fields we keep, each checked. */
function cleanBooking(b, old) {
  const kind = b.kind === 'base' ? 'base' : 'custom';
  const t = b.track && typeof b.track === 'object' ? b.track : null;
  const uri = t ? spotifyTrackUri(t.uri || t.url) : '';
  const at = Date.parse(b.at);
  return {
    id: old?.id || Date.now() + Math.floor(Math.random() * 1000),
    kind,
    baseId: kind === 'base' ? Number(b.baseId) || null : null,
    title: str(b.title, 80),
    client: str(b.client, 80),
    celebrating: str(b.celebrating, 40),
    celebratingOther: str(b.celebratingOther, 80),
    interests: Array.isArray(b.interests) ? [...new Set(b.interests.map((x) => str(x, 30)).filter(Boolean))].slice(0, 4) : [],
    color: HEX.test(b.color || '') ? b.color : '#b8f23a',
    track: uri ? { uri, url: `https://open.spotify.com/track/${uri.split(':')[2]}`, name: str(t.name, 120), artist: str(t.artist, 120), image: /^https:\/\/i\.scdn\.co\//.test(t.image || '') ? t.image : '', durationMs: num(t.durationMs, 0, 3600000, 0) } : null,
    message: str(b.message, 120),
    lookId: b.lookId != null && b.lookId !== '' ? Number(b.lookId) || null : null,
    where: str(b.where, 40),
    at: Number.isFinite(at) ? new Date(at).toISOString() : old?.at || new Date().toISOString(),
    by: str(b.by, 40) || old?.by || '',
    status: old?.status || 'scheduled',
    made: old?.made || new Date().toISOString(),
    times: old?.times || {},
  };
}
/** A Spotify track link (open.spotify.com/track/…) or URI → spotify:track:…, or '' if it isn't one. */
export function spotifyTrackUri(v) {
  const t = String(v || '').trim();
  const m = /open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/([A-Za-z0-9]+)/.exec(t);
  const u = m ? `spotify:track:${m[1]}` : t;
  return SPOTIFY_TRACK.test(u) ? u : '';
}

export function createBottle({ supportDir }) {
  const file = join(supportDir, 'bottle-shows.json');
  let db = { settings: { ...DEFAULTS }, bookings: [], bases: [], run: null };
  let loaded = false;
  const load = async () => { if (loaded) return; loaded = true; try { const j = JSON.parse(await fs.readFile(file, 'utf8')); db = { ...db, ...j, settings: { ...DEFAULTS, ...(j.settings || {}) }, run: null }; } catch {} };
  let saving = Promise.resolve();
  const save = () => { const snap = JSON.stringify({ settings: db.settings, bookings: db.bookings, bases: db.bases }, null, 2); saving = saving.then(async () => { try { await fs.mkdir(supportDir, { recursive: true }); await fs.writeFile(file + '.tmp', snap); await fs.rename(file + '.tmp', file); } catch {} }); return saving; };

  // Phone sign-ins: a token per phone, good for 16 hours (a night's shift). Kept in memory, so a restart signs them out.
  const tokens = new Map();
  const tokenOk = (req) => { const t = String(req.headers['x-bottle-token'] || new URL(req.url, 'http://x').searchParams.get('t') || ''); const exp = tokens.get(t); if (!exp) return false; if (exp < Date.now()) { tokens.delete(t); return false; } return true; };
  // Slow down guessing: after 5 wrong passwords from one address, wait 30 s.
  const wrong = new Map();

  let spToken = { value: '', exp: 0 };
  async function spotifySearch(q) {
    const { spotifyClientId: id, spotifySecret: secret } = db.settings;
    if (!id || !secret) return { status: 400, body: { error: 'Spotify search isn’t set up — paste a Spotify track link instead (Share › Copy song link), or add the Spotify keys on the Mac in Bottle shows › Settings', needsKeys: true } };
    if (spToken.exp < Date.now() + 10000) {
      const r = await fetch('https://accounts.spotify.com/api/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64') }, body: 'grant_type=client_credentials' });
      if (!r.ok) return { status: 502, body: { error: 'Spotify refused the keys — check them in Bottle shows › Settings' } };
      const j = await r.json(); spToken = { value: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
    }
    const r = await fetch(`https://api.spotify.com/v1/search?type=track&limit=12&q=${encodeURIComponent(q)}`, { headers: { Authorization: `Bearer ${spToken.value}` } });
    if (!r.ok) return { status: 502, body: { error: 'Spotify search didn’t answer' } };
    const j = await r.json();
    const tracks = (j.tracks?.items || []).map((t) => ({ uri: t.uri, url: t.external_urls?.spotify || '', name: t.name, artist: (t.artists || []).map((a) => a.name).join(', '), image: t.album?.images?.[t.album.images.length > 1 ? 1 : 0]?.url || '', durationMs: t.duration_ms || 0 }));
    return { status: 200, body: { tracks } };
  }
  /** A pasted link, without keys: Spotify's oEmbed gives the title (no length — the bottle girl can set it). */
  async function spotifyLookup(link) {
    const uri = spotifyTrackUri(link); if (!uri) return { status: 400, body: { error: 'That isn’t a Spotify song link' } };
    const url = `https://open.spotify.com/track/${uri.split(':')[2]}`;
    try { const r = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`); const j = r.ok ? await r.json() : {}; return { status: 200, body: { track: { uri, url, name: j.title || 'Spotify song', artist: '', image: /^https:\/\/i\.scdn\.co\//.test(j.thumbnail_url || '') ? j.thumbnail_url : '', durationMs: 0 } } }; }
    catch { return { status: 200, body: { track: { uri, url, name: 'Spotify song', artist: '', image: '', durationMs: 0 } } }; }
  }

  /** What a phone (or the Mac page) sees: never the password or the Spotify secret. */
  const publicState = (local) => {
    const s = db.settings;
    return {
      now: Date.now(), passwordSet: !!s.password,
      settings: { standbyLevel: s.standbyLevel, standbyFade: s.standbyFade, goFade: s.goFade, endFade: s.endFade, handBack: s.handBack, handBackFade: s.handBackFade, dueWarn: s.dueWarn, customLookId: s.customLookId, spotifySearch: !!(s.spotifyClientId && s.spotifySecret), ...(local ? { spotifyClientId: s.spotifyClientId, spotifySecretSet: !!s.spotifySecret } : {}) },
      bookings: db.bookings, bases: db.bases, run: db.run,
    };
  };
  const live = () => db.bookings.find((b) => ['standby', 'go', 'running', 'ended'].includes(b.status));
  function action(id, what) {
    const b = db.bookings.find((x) => x.id === Number(id)); if (!b) return { status: 404, body: { error: 'That show isn’t on the schedule any more' } };
    const other = live();
    const stamp = (st) => { b.status = st; b.times = { ...(b.times || {}), [st]: new Date().toISOString() }; };
    if (what === 'standby') {
      if (other && other.id !== b.id) return { status: 409, body: { error: `${other.title || 'Another bottle show'} is on — complete it first` } };
      if (b.status !== 'scheduled') return { status: 409, body: { error: 'This show is already on' } };
      stamp('standby');
    } else if (what === 'go') {
      if (other && other.id !== b.id) return { status: 409, body: { error: `${other.title || 'Another bottle show'} is on — complete it first` } };
      if (b.status !== 'standby' && b.status !== 'scheduled') return { status: 409, body: { error: 'Press Standby first' } };
      if (b.status === 'scheduled') stamp('standby');
      stamp('go');
    } else if (what === 'complete') {
      if (b.status === 'scheduled' || b.status === 'complete') return { status: 409, body: { error: 'This show hasn’t run' } };
      stamp('complete');
    } else if (what === 'abort') {
      if (!['standby', 'go', 'running', 'ended'].includes(b.status)) return { status: 409, body: { error: 'Nothing to stop' } };
      b.status = 'scheduled'; b.times = { ...(b.times || {}), aborted: new Date().toISOString() };
    } else if (what === 'cancel') { stamp('cancelled'); }
    else return { status: 400, body: { error: 'Unknown action' } };
    void save();
    return { status: 200, body: { ok: true, booking: b } };
  }

  /**
   * Handle a /bottle request; false if it isn't one. `local` = from this Mac (the Kinelight window), which needs no
   * sign-in for the API (the Mac page has its own password screen).
   */
  async function handle(req, res, { local, readBody, json, page }) {
    const url = new URL(req.url, 'http://x'), p = url.pathname;
    if (!p.startsWith('/bottle')) return false;
    await load();
    const body = async () => { try { return JSON.parse((await readBody(req)).toString('utf8') || '{}'); } catch { return {}; } };
    if ((p === '/bottle' || p === '/bottle/') && req.method === 'GET') {
      try { const html = await fs.readFile(page); res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(html); }
      catch { json(res, 404, { error: 'bottle.html missing' }); }
      return true;
    }
    if (p === '/bottle/login' && req.method === 'POST') {
      const ip = String(req.socket.remoteAddress || ''), w = wrong.get(ip);
      if (w && w.n >= 5 && Date.now() - w.at < 30000) { json(res, 429, { error: 'Too many tries — wait 30 seconds' }); return true; }
      if (!db.settings.password) { json(res, 403, { error: 'No password yet — set one on the Mac in Bottle shows › Settings' }); return true; }
      const b = await body();
      if (!check(b.password, db.settings.password)) { wrong.set(ip, { n: (w && Date.now() - w.at < 30000 ? w.n : 0) + 1, at: Date.now() }); json(res, 401, { error: 'Wrong password' }); return true; }
      wrong.delete(ip);
      const t = randomBytes(24).toString('hex'); tokens.set(t, Date.now() + 16 * 3600000);
      json(res, 200, { ok: true, token: t }); return true;
    }
    const ok = local || tokenOk(req);
    if (!ok) { json(res, 401, { error: 'Sign in', signIn: true }); return true; }
    if (p === '/bottle/state' && req.method === 'GET') { json(res, 200, publicState(local)); return true; }
    if (p === '/bottle/booking' && req.method === 'POST') {
      const b = await body(), old = b.id ? db.bookings.find((x) => x.id === Number(b.id)) : null;
      if (b.id && !old) { json(res, 404, { error: 'That show isn’t on the schedule any more' }); return true; }
      if (old && old.status !== 'scheduled') { json(res, 409, { error: 'A show that’s on can’t be changed' }); return true; }
      const c = cleanBooking(b, old);
      if (!c.client) { json(res, 400, { error: 'Add the client’s name' }); return true; }
      if (c.kind === 'base' && !db.bases.some((x) => x.id === c.baseId)) { json(res, 400, { error: 'Pick a bottle show' }); return true; }
      if (c.kind === 'custom' && !c.track) { json(res, 400, { error: 'Pick a song from Spotify' }); return true; }
      if (!c.title) c.title = c.kind === 'base' ? db.bases.find((x) => x.id === c.baseId)?.name || 'Bottle show' : `${c.client}'s show`;
      db.bookings = old ? db.bookings.map((x) => (x.id === old.id ? c : x)) : [...db.bookings, c];
      await save(); json(res, 200, { ok: true, booking: c }); return true;
    }
    if (p === '/bottle/delete' && req.method === 'POST') {
      const b = await body(), x = db.bookings.find((y) => y.id === Number(b.id));
      if (x && ['standby', 'go', 'running', 'ended'].includes(x.status)) { json(res, 409, { error: 'That show is on' }); return true; }
      db.bookings = db.bookings.filter((y) => y.id !== Number(b.id)); await save(); json(res, 200, { ok: true }); return true;
    }
    if (p === '/bottle/action' && req.method === 'POST') { const b = await body(); const r = action(b.id, String(b.action || '')); json(res, r.status, r.body); return true; }
    if (p === '/bottle/spotify/search' && req.method === 'GET') { try { const r = await spotifySearch(str(url.searchParams.get('q'), 100)); json(res, r.status, r.body); } catch { json(res, 502, { error: 'Spotify can’t be reached — is this Mac online?' }); } return true; }
    if (p === '/bottle/spotify/link' && req.method === 'GET') { const r = await spotifyLookup(url.searchParams.get('url')); json(res, r.status, r.body); return true; }
    // ---- From this Mac only: the Kinelight window ----
    if (!local) { json(res, 403, { error: 'Only from the Mac' }); return true; }
    if (p === '/bottle/run' && req.method === 'POST') {
      // What the window is doing with the show that's on; it can also move that booking on (go → running → ended).
      const b = await body();
      db.run = b.run && typeof b.run === 'object' ? { bookingId: Number(b.run.bookingId) || null, phase: str(b.run.phase, 20), at: Number(b.run.at) || Date.now(), endsAt: Number(b.run.endsAt) || null, error: str(b.run.error, 200) } : null;
      if (b.status && STATUSES.has(b.status) && b.id) { const x = db.bookings.find((y) => y.id === Number(b.id)); if (x && x.status !== b.status) { x.status = b.status; x.times = { ...(x.times || {}), [b.status]: new Date().toISOString() }; await save(); } }
      json(res, 200, { ok: true }); return true;
    }
    if (p === '/bottle/bases' && req.method === 'POST') {
      const b = await body();
      db.bases = (Array.isArray(b.bases) ? b.bases : []).slice(0, 60).map((x) => ({ id: Number(x.id) || 0, name: str(x.name, 80), duration: num(x.duration, 0, 3600, 0), occasion: str(x.occasion, 30), lookId: x.lookId != null ? Number(x.lookId) || null : null })).filter((x) => x.id);
      await save(); json(res, 200, { ok: true }); return true;
    }
    if (p === '/bottle/settings' && req.method === 'POST') {
      const b = await body(), s = db.settings;
      if (b.password != null) { const pw = String(b.password); if (pw.length < 4) { json(res, 400, { error: 'Use at least 4 characters' }); return true; } if (s.password && !check(b.oldPassword, s.password)) { json(res, 401, { error: 'The current password is wrong' }); return true; } s.password = hash(pw); tokens.clear(); }
      if (b.standbyLevel != null) s.standbyLevel = num(b.standbyLevel, 0, 1, s.standbyLevel);
      if (b.standbyFade != null) s.standbyFade = num(b.standbyFade, 0, 60, s.standbyFade);
      if (b.goFade != null) s.goFade = num(b.goFade, 0, 30, s.goFade);
      if (b.endFade != null) s.endFade = num(b.endFade, 0, 30, s.endFade);
      if (b.handBack != null) s.handBack = num(b.handBack, 0, 30, s.handBack);
      if (b.handBackFade != null) s.handBackFade = num(b.handBackFade, 0, 30, s.handBackFade);
      if (b.dueWarn != null) s.dueWarn = num(b.dueWarn, 1, 120, s.dueWarn);
      if (b.customLookId !== undefined) s.customLookId = b.customLookId == null || b.customLookId === '' ? null : Number(b.customLookId) || null;
      if (b.spotifyClientId != null) { s.spotifyClientId = str(b.spotifyClientId, 100); spToken = { value: '', exp: 0 }; }
      if (b.spotifySecret != null) { s.spotifySecret = str(b.spotifySecret, 100); spToken = { value: '', exp: 0 }; }
      await save(); json(res, 200, { ok: true, state: publicState(true) }); return true;
    }
    if (p === '/bottle/check' && req.method === 'POST') { const b = await body(); json(res, 200, { ok: !db.settings.password || check(b.password, db.settings.password), passwordSet: !!db.settings.password }); return true; }
    json(res, 404, { error: 'Not found' }); return true;
  }
  return { handle };
}
