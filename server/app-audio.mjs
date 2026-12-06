// App audio: play another app's sound (Spotify, Apple Music, a browser…) out of a chosen output and channel pair,
// at a level Kinelight controls. The work is done by the little Mac helper `kinelight-apptap` (packaging/apptap),
// which uses macOS's own app-audio taps (macOS 14.2+). This module runs it, keeps the routes, and answers the page.
//
// Routes live in ~/Library/Application Support/Kinelight/app-audio.json: they belong to this Mac's sound outputs.
import { spawn, execFile } from 'node:child_process';
import { existsSync, statSync, promises as fs } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { release } from 'node:os';

const here = dirname(fileURLToPath(import.meta.url));

/** Why it can't run on this computer ('' = it can). */
export function appAudioUnsupported() {
  if (process.env.KINELIGHT_APPAUDIO_TEST === '1') return ''; // tests run a stand-in helper
  if (process.platform !== 'darwin') return 'App audio needs a Mac.';
  const [major, minor] = release().split('.').map(Number); // Darwin 23.2 = macOS 14.2
  if (major < 23 || (major === 23 && minor < 2)) return 'App audio needs macOS Sonoma 14.2 or newer.';
  return '';
}

const clamp = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
const cleanRoute = (r, i) => ({
  id: Math.max(1, Math.round(clamp(r?.id, 1, 1e9, i + 1))),
  bundle: String(r?.bundle || '').slice(0, 200), name: String(r?.name || '').slice(0, 120),
  output: String(r?.output || '').slice(0, 300), outputName: String(r?.outputName || '').slice(0, 120),
  channel: Math.round(clamp(r?.channel, 0, 62, 0)), level: clamp(r?.level, 0, 1, 1), boost: clamp(r?.boost, 0, 18, 0),
  on: r?.on !== false,
});
const gainOf = (r) => (r.on ? r.level * Math.pow(10, r.boost / 20) : 0);

export function createAppAudio({ supportDir }) {
  const file = join(supportDir, 'app-audio.json');
  let routes = [];
  let helper = null, out = '', apps = [], outputs = [], status = {}, levels = {}, error = '', building = false, restarts = 0;
  let listWait = [];
  let stopped = false;
  let saveTimer = null;

  const load = async () => { try { const j = JSON.parse(await fs.readFile(file, 'utf8')); routes = (Array.isArray(j.routes) ? j.routes : []).slice(0, 16).map(cleanRoute); } catch { routes = []; } };
  const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(async () => { try { await fs.mkdir(supportDir, { recursive: true }); await fs.writeFile(file, JSON.stringify({ routes }, null, 2)); } catch { /* next change saves again */ } }, 600); };

  /** The helper: next to this file in the app; in the browser version it's built once from its source. */
  const source = join(here, '..', 'packaging', 'apptap', 'apptap.m');
  const built = join(supportDir, 'kinelight-apptap');
  const binary = () => [join(here, 'kinelight-apptap'), built].find((p) => existsSync(p)) || null;
  const build = () => new Promise((resolve) => {
    if (!existsSync(source)) { error = 'App audio isn’t in this copy of Kinelight — it was built without the Mac developer tools.'; return resolve(false); }
    try { if (existsSync(built) && statSync(built).mtimeMs >= statSync(source).mtimeMs) return resolve(true); } catch { /* build it */ }
    building = true;
    execFile('xcrun', ['clang', '-fobjc-arc', '-O2', '-mmacosx-version-min=14.2', '-framework', 'Foundation', '-framework', 'AppKit', '-framework', 'CoreAudio', source, '-o', built], { timeout: 120000 }, (err, _o, stderr) => {
      building = false;
      if (err) { error = /xcrun|developer tools|xcode-select/i.test(String(stderr) + err.message) ? 'The Mac developer tools are needed once to build app audio: open Terminal and run  xcode-select --install' : `Couldn't build app audio: ${String(stderr || err.message).split('\n').filter(Boolean).slice(0, 3).join(' ')}`; resolve(false); }
      else { error = ''; resolve(true); }
    });
  });

  const send = (msg) => { if (helper?.stdin.writable) helper.stdin.write(JSON.stringify(msg) + '\n'); };
  const pushRoutes = () => send({ cmd: 'set', routes: routes.map((r) => ({ id: String(r.id), bundle: r.bundle, output: r.output, channel: r.channel, gain: gainOf(r), on: r.on && !!r.bundle && !!r.output })) });

  async function ensure() {
    if (helper || appAudioUnsupported()) return !!helper;
    let bin = binary();
    if (!bin) { if (building || !(await build())) return false; bin = binary(); if (!bin) return false; }
    error = '';
    const child = spawn(bin, [], { stdio: ['pipe', 'pipe', 'pipe'] });
    helper = child; out = '';
    let errText = '';
    child.stdout.on('data', (d) => {
      out += d;
      let i;
      while ((i = out.indexOf('\n')) >= 0) {
        const line = out.slice(0, i); out = out.slice(i + 1);
        let m; try { m = JSON.parse(line); } catch { continue; }
        if (m.type === 'list') { apps = Array.isArray(m.apps) ? m.apps : []; outputs = Array.isArray(m.outputs) ? m.outputs : []; const w = listWait; listWait = []; w.forEach((f) => f()); }
        else if (m.type === 'routes') status = m.routes || {};
        else if (m.type === 'levels') levels = m.levels || {};
        else if (m.type === 'hello') restarts = 0;
      }
    });
    child.stderr.on('data', (d) => { errText = (errText + d).slice(-600); });
    child.on('error', (e) => { error = `App audio couldn't start: ${e.message}`; });
    child.on('exit', (code) => {
      if (helper === child) helper = null;
      levels = {}; status = {};
      if (code && code !== 0) error = /Symbol not found|built for macOS/i.test(errText) ? 'App audio needs macOS Sonoma 14.2 or newer.' : `App audio stopped (${code})${errText ? ': ' + errText.split('\n')[0] : ''}`;
      // Something to play: start it again (a few times, slower each time).
      if (!stopped && routes.some((r) => r.on) && restarts < 5) { restarts++; setTimeout(() => { void ensure().then((ok) => ok && pushRoutes()); }, 1500 * restarts); }
    });
    pushRoutes();
    return true;
  }

  /** Ask the helper what apps and outputs there are (waits up to 1.5 s for the answer). */
  async function list() {
    if (!(await ensure())) return;
    await new Promise((resolve) => { listWait.push(resolve); send({ cmd: 'list' }); setTimeout(resolve, 1500); });
  }

  const state = () => {
    const why = appAudioUnsupported();
    return {
      supported: !why, reason: why || error, building, running: !!helper,
      apps, outputs,
      routes: routes.map((r) => ({ ...r, status: status[String(r.id)]?.status || (r.on ? (helper ? 'starting' : 'stopped') : 'off'), error: status[String(r.id)]?.error, meter: levels[String(r.id)] || 0 })),
    };
  };

  return {
    async start() { await load(); if (routes.some((r) => r.on) && !appAudioUnsupported()) { if (await ensure()) pushRoutes(); } },
    async handle(req, res, { json, readBody, isLocal }) {
      const u = new URL(req.url, 'http://x');
      if (!u.pathname.startsWith('/appaudio')) return false;
      if (u.pathname === '/appaudio' && req.method === 'GET') {
        if (u.searchParams.get('list') === '1') await list();
        json(res, 200, state()); return true;
      }
      if (!isLocal(req)) { json(res, 403, { error: 'Only from this Mac' }); return true; }
      let b = {}; try { b = JSON.parse((await readBody(req)).toString('utf8') || '{}'); } catch { /* empty */ }
      if (u.pathname === '/appaudio/routes' && req.method === 'POST') {
        routes = (Array.isArray(b.routes) ? b.routes : []).slice(0, 16).map(cleanRoute);
        save();
        if (routes.length && (await ensure())) pushRoutes();
        else if (!routes.length) pushRoutes();
        json(res, 200, state()); return true;
      }
      // A fader (MIDI or the page): just the level, many times a second.
      if (u.pathname === '/appaudio/level' && req.method === 'POST') {
        const r = routes.find((x) => x.id === Number(b.id));
        if (r) {
          if (b.level != null) r.level = clamp(b.level, 0, 1, r.level);
          if (b.on != null && !!b.on !== r.on) { r.on = !!b.on; if (await ensure()) pushRoutes(); }
          else send({ cmd: 'gain', id: String(r.id), gain: gainOf(r) });
          save();
        }
        json(res, 200, { ok: !!r }); return true;
      }
      json(res, 404, { error: 'Not found' }); return true;
    },
    stop() { stopped = true; if (helper) { try { helper.stdin.end(); } catch { /* gone */ } helper.kill('SIGTERM'); } },
  };
}
