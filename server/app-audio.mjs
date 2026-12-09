// Sound mixer: feeds (FOH, the foyer, a second room…), each an output and channel pair with its own master, and the
// sources mixed into each one at their own level — Kinelight's show sound, apps (Spotify, Apple Music, a browser…) and
// inputs (a microphone or line in: one channel or a pair of an input device). A source can be muted everywhere at once.
//
// The main feed is where Kinelight's own sound already plays (Settings › Sound output): there Kinelight plays exactly as
// it always has, and only apps are added by the helper. In every other feed, Kinelight's sound is a copy. The work is
// done by the little Mac helper `kinelight-apptap` (packaging/apptap, macOS 14.2+); this module runs it, keeps the
// mixer, and answers the page.
//
// Kept in ~/Library/Application Support/Kinelight/sound-mixer.json: it belongs to this Mac's sound outputs.
import { spawn, execFile } from 'node:child_process';
import { existsSync, statSync, promises as fs } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { release } from 'node:os';

const here = dirname(fileURLToPath(import.meta.url));

/** Why it can't run on this computer ('' = it can). */
export function appAudioUnsupported() {
  if (process.env.KINELIGHT_APPAUDIO_TEST === '1') return ''; // tests run a stand-in helper
  if (process.platform !== 'darwin') return 'The sound mixer needs a Mac.';
  const [major, minor] = release().split('.').map(Number); // Darwin 23.2 = macOS 14.2
  if (major < 23 || (major === 23 && minor < 2)) return 'The sound mixer needs macOS Sonoma 14.2 or newer.';
  return '';
}

/** Kinelight's own sound is always source 0. */
export const KINELIGHT = 0;
const clamp = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
const int = (v, lo, hi, d) => Math.round(clamp(v, lo, hi, d));
const cleanFeed = (f, i) => ({
  id: int(f?.id, 1, 999, i + 1), name: String(f?.name || `Feed ${i + 1}`).slice(0, 40),
  output: String(f?.output || '').slice(0, 300), outputName: String(f?.outputName || '').slice(0, 120),
  channel: int(f?.channel, 0, 62, 0), level: clamp(f?.level, 0, 1, 1), mute: !!f?.mute, main: !!f?.main,
});
const cleanSource = (s, i) => s?.kind === 'input' ? {
  id: int(s?.id, 1, 999, i + 1), kind: 'input', bundle: '', name: String(s?.name || 'Input').slice(0, 120),
  input: String(s?.input || '').slice(0, 300), inputName: String(s?.inputName || '').slice(0, 120),
  channel: int(s?.channel, 0, 63, 0), stereo: !!s?.stereo, boost: clamp(s?.boost, 0, 24, 0), mute: !!s?.mute,
} : {
  id: int(s?.id, 1, 999, i + 1), bundle: String(s?.bundle || '').slice(0, 200), name: String(s?.name || '').slice(0, 120),
  boost: clamp(s?.boost, 0, 18, 0), mute: !!s?.mute,
};
export function cleanMixer(m) {
  const feeds = (Array.isArray(m?.feeds) ? m.feeds : []).slice(0, 8).map(cleanFeed);
  // Exactly one main feed (where Kinelight's own sound plays), if there are any feeds.
  if (feeds.length && !feeds.some((f) => f.main)) feeds[0].main = true;
  let seen = false; for (const f of feeds) { if (f.main && seen) f.main = false; if (f.main) seen = true; }
  const sources = (Array.isArray(m?.sources) ? m.sources : []).slice(0, 15).map(cleanSource).filter((s) => s.id !== KINELIGHT && (s.kind === 'input' ? s.input : s.bundle));
  const sends = {};
  for (const [k, v] of Object.entries(m?.sends || {})) {
    const [f, s] = k.split(':').map(Number);
    if (feeds.some((x) => x.id === f) && (s === KINELIGHT || sources.some((x) => x.id === s))) sends[`${f}:${s}`] = clamp(v, 0, 1, 0);
  }
  return { feeds, sources, sends };
}

export function createAppAudio({ supportDir }) {
  const file = join(supportDir, 'sound-mixer.json');
  let mixer = { feeds: [], sources: [], sends: {} };
  /** Kinelight's own Sound output level and mute, from the page: the main feed's master, and what a copy is made from. */
  let main = { volume: 1, muted: false };
  let helper = null, out = '', apps = [], outputs = [], inputs = [], mic = '', selfBundle = '', report = {}, levels = {}, error = '', building = false, restarts = 0;
  let listWait = [];
  let stopped = false;
  let saveTimer = null;

  const load = async () => { try { mixer = cleanMixer(JSON.parse(await fs.readFile(file, 'utf8'))); } catch { mixer = cleanMixer({}); } };
  const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(async () => { try { await fs.mkdir(supportDir, { recursive: true }); await fs.writeFile(file, JSON.stringify(mixer, null, 2)); } catch { /* next change saves again */ } }, 600); };

  /** The helper: next to this file in the app; in the browser version it's built once from its source. */
  const source = join(here, '..', 'packaging', 'apptap', 'apptap.m');
  const built = join(supportDir, 'kinelight-apptap');
  const binary = () => [join(here, 'kinelight-apptap'), built].find((p) => existsSync(p)) || null;
  const build = () => new Promise((resolve) => {
    if (!existsSync(source)) { error = 'The sound mixer isn’t in this copy of Kinelight — it was built without the Mac developer tools.'; return resolve(false); }
    try { if (existsSync(built) && statSync(built).mtimeMs >= statSync(source).mtimeMs) return resolve(true); } catch { /* build it */ }
    building = true;
    execFile('xcrun', ['clang', '-fobjc-arc', '-O2', '-mmacosx-version-min=14.2', '-framework', 'Foundation', '-framework', 'AppKit', '-framework', 'CoreAudio', '-framework', 'AVFoundation', source, '-o', built], { timeout: 120000 }, (err, _o, stderr) => {
      building = false;
      if (err) { error = /xcrun|developer tools|xcode-select/i.test(String(stderr) + err.message) ? 'The Mac developer tools are needed once for the sound mixer: open Terminal and run  xcode-select --install' : `Couldn't build the sound mixer: ${String(stderr || err.message).split('\n').filter(Boolean).slice(0, 3).join(' ')}`; resolve(false); }
      else { error = ''; resolve(true); }
    });
  });

  const send = (msg) => { if (helper?.stdin.writable) helper.stdin.write(JSON.stringify(msg) + '\n'); };
  const boostOf = (s) => Math.pow(10, (s?.boost || 0) / 20);
  /** What a source plays at in a feed: its fader × the feed's master (× its boost). */
  const gainOf = (feed, sid) => {
    if (feed.mute) return 0;
    if (sid !== KINELIGHT && mixer.sources.find((s) => s.id === sid)?.mute) return 0;
    const fader = mixer.sends[`${feed.id}:${sid}`] ?? 0;
    if (feed.main) return main.muted ? 0 : fader * boostOf(mixer.sources.find((s) => s.id === sid)) * main.volume;
    if (sid === KINELIGHT) {
      // A copy of Kinelight's sound already carries the Sound output level: that is taken back out, so this feed's
      // faders alone set how loud it is here. (Fades and the soundboard's ducking stay in, as they should.)
      return Math.min(16, (fader * feed.level) / Math.max(0.05, main.volume));
    }
    return fader * boostOf(mixer.sources.find((s) => s.id === sid)) * feed.level;
  };
  /** The sources the helper plays into a feed (the main feed's Kinelight sound already plays there by itself). */
  const feedSources = (feed) => [
    ...(feed.main ? [] : [{ id: String(KINELIGHT), self: true, mute: false, gain: gainOf(feed, KINELIGHT), on: (mixer.sends[`${feed.id}:${KINELIGHT}`] ?? 0) > 0 }]),
    ...mixer.sources.map((s) => ({ id: String(s.id), src: s, mute: true, gain: gainOf(feed, s.id), on: (mixer.sends[`${feed.id}:${s.id}`] ?? 0) > 0 })),
  ].filter((s) => s.on).map((s) => ({ id: s.id, ...(s.self ? { self: true } : s.src.kind === 'input' ? { input: s.src.input, channel: s.src.channel, stereo: s.src.stereo } : { bundle: s.src.bundle }), mute: s.mute, gain: s.gain }));
  const needed = () => mixer.feeds.some((f) => f.output && feedSources(f).length > 0);
  const pushAll = () => send({ cmd: 'set', feeds: mixer.feeds.map((f) => ({ id: String(f.id), output: f.output, channel: f.channel, on: !!f.output && feedSources(f).length > 0, sources: feedSources(f) })) });
  /** Just the levels (a fader moving): no rebuilding. A source turned fully down, or up from 0, is a rebuild. */
  const pushGains = () => { for (const f of mixer.feeds) for (const s of feedSources(f)) send({ cmd: 'gain', feed: String(f.id), source: s.id, gain: s.gain }); };
  const shapeOf = () => JSON.stringify(mixer.feeds.map((f) => [f.id, f.output, f.channel, feedSources(f).map((s) => s.id)]));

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
        if (m.type === 'list') { apps = Array.isArray(m.apps) ? m.apps : []; outputs = Array.isArray(m.outputs) ? m.outputs : []; inputs = Array.isArray(m.inputs) ? m.inputs : []; mic = String(m.mic || ''); selfBundle = String(m.self || ''); const w = listWait; listWait = []; w.forEach((f) => f()); }
        else if (m.type === 'feeds') report = m.feeds || {};
        else if (m.type === 'levels') levels = m.levels || {};
        else if (m.type === 'hello') restarts = 0;
      }
    });
    child.stderr.on('data', (d) => { errText = (errText + d).slice(-600); });
    child.on('error', (e) => { error = `The sound mixer couldn't start: ${e.message}`; });
    child.on('exit', (code) => {
      if (helper === child) helper = null;
      levels = {}; report = {};
      if (code && code !== 0) error = /Symbol not found|built for macOS/i.test(errText) ? 'The sound mixer needs macOS Sonoma 14.2 or newer.' : `The sound mixer stopped (${code})${errText ? ': ' + errText.split('\n')[0] : ''}`;
      // Something to play: start it again (a few times, slower each time).
      if (!stopped && needed() && restarts < 5) { restarts++; setTimeout(() => { void ensure().then((ok) => ok && pushAll()); }, 1500 * restarts); }
    });
    pushAll();
    return true;
  }

  /** Ask the helper what apps, outputs and inputs there are (waits up to 1.5 s for the answer). */
  async function list() {
    if (!(await ensure())) return;
    await new Promise((resolve) => { listWait.push(resolve); send({ cmd: 'list' }); setTimeout(resolve, 1500); });
  }

  const state = () => {
    const why = appAudioUnsupported();
    return {
      supported: !why, reason: why || error, building, running: !!helper, selfBundle,
      apps, outputs, inputs, mic, main,
      ...mixer,
      status: Object.fromEntries(mixer.feeds.map((f) => [f.id, report[String(f.id)] || { status: f.output && feedSources(f).length ? (helper ? 'starting' : 'stopped') : 'off' }])),
      levels,
    };
  };

  /** Apply a new mixer: rebuild what changed shape, otherwise just move the levels. */
  // A fader pulled right down: the source is turned to 0 at once but only taken out of the mix a few seconds later,
  // so a fader swept through 0 (or a quick off-and-on) never makes the rest of that feed drop out while it rebuilds.
  let laterTimer = null;
  const inMix = () => mixer.feeds.map((f) => ({ id: String(f.id), src: feedSources(f).map((x) => x.id) }));
  async function apply(next) {
    const before = shapeOf(), was = inMix();
    mixer = cleanMixer(next);
    save();
    clearTimeout(laterTimer);
    if (before === shapeOf()) { if (helper) pushGains(); return; }
    // Only sources taken out (same feeds, same outputs): silence them now, rebuild in 3 s.
    const now = inMix();
    const onlyOut = JSON.stringify(mixer.feeds.map((f) => [f.id, f.output, f.channel])) === JSON.stringify(JSON.parse(before).map((x) => [x[0], x[1], x[2]]))
      && now.every((f) => { const w = was.find((x) => x.id === f.id); return w && f.src.every((id) => w.src.includes(id)); });
    if (onlyOut && helper) {
      pushGains();
      for (const w of was) { const f = now.find((x) => x.id === w.id); for (const id of w.src) if (!f?.src.includes(id)) send({ cmd: 'gain', feed: w.id, source: id, gain: 0 }); }
      laterTimer = setTimeout(pushAll, 3000);
      return;
    }
    if (!needed()) { pushAll(); return; }
    if (!(await ensure())) return;
    pushAll();
  }

  return {
    async start() { await load(); if (needed() && !appAudioUnsupported()) { if (await ensure()) pushAll(); } },
    async handle(req, res, { json, readBody, isLocal }) {
      const u = new URL(req.url, 'http://x');
      if (!u.pathname.startsWith('/appaudio')) return false;
      if (u.pathname === '/appaudio' && req.method === 'GET') {
        if (u.searchParams.get('list') === '1') await list();
        json(res, 200, state()); return true;
      }
      if (!isLocal(req)) { json(res, 403, { error: 'Only from this Mac' }); return true; }
      let b = {}; try { b = JSON.parse((await readBody(req)).toString('utf8') || '{}'); } catch { /* empty */ }
      // The whole mixer (feeds, sources, every fader).
      if (u.pathname === '/appaudio/mixer' && req.method === 'POST') {
        await apply(b);
        json(res, 200, state()); return true;
      }
      // One fader, many times a second: a source in a feed ({feed, source, level}), a feed's master ({feed, level}),
      // a feed's mute ({feed, mute}), or a source's mute in every feed ({source, mute}).
      if (u.pathname === '/appaudio/fader' && req.method === 'POST' && b.feed == null && b.source != null && b.mute != null) {
        const next = structuredClone(mixer), src = next.sources.find((x) => x.id === Number(b.source));
        if (src) { src.mute = !!b.mute; await apply(next); }
        json(res, 200, { ok: !!src }); return true;
      }
      if (u.pathname === '/appaudio/fader' && req.method === 'POST') {
        const f = mixer.feeds.find((x) => x.id === Number(b.feed));
        if (f) {
          const next = structuredClone(mixer), nf = next.feeds.find((x) => x.id === f.id);
          if (b.source != null) next.sends[`${f.id}:${Number(b.source)}`] = clamp(b.level, 0, 1, 0);
          else if (b.level != null) nf.level = clamp(b.level, 0, 1, nf.level);
          if (b.mute != null) nf.mute = !!b.mute;
          await apply(next);
        }
        json(res, 200, { ok: !!f }); return true;
      }
      // Kinelight's own Sound output level and mute (the main feed's master).
      if (u.pathname === '/appaudio/main' && req.method === 'POST') {
        main = { volume: clamp(b.volume, 0, 1, main.volume), muted: b.muted != null ? !!b.muted : main.muted };
        if (helper) pushGains();
        json(res, 200, { ok: true }); return true;
      }
      json(res, 404, { error: 'Not found' }); return true;
    },
    stop() { stopped = true; if (helper) { try { helper.stdin.end(); } catch { /* gone */ } helper.kill('SIGTERM'); } },
  };
}
