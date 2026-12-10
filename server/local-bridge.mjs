import { createServer } from 'node:http';
import { aiLooks } from './ai-looks.mjs';
import { execFile } from 'node:child_process';
import { promises as fs, existsSync, createWriteStream, createReadStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { basename, join, resolve as resolvePath } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { buildOflIndex } from './ofl-index.mjs';
import { updateGobos, goboPic } from './gobo-update.mjs';
import { createOutput, interfaces, nodesOf } from './dmx-output.mjs';
import { createRemote } from './remote.mjs';
import { createLicence } from './licence.mjs';
import { createPeer } from './peer.mjs';
import { createAppAudio } from './app-audio.mjs';
import { createBottle } from './bottle.mjs';

const PORT = 8787;
const licence = createLicence({ port: PORT, appVersion: process.env.KINELIGHT_VERSION || '0.1.0' });
// Settings live in ~/Library/Application Support/Kinelight (older ones from the Lumen folder are picked up once).
const supportDir = join(homedir(), 'Library/Application Support/Kinelight');
const oldSupportDir = join(homedir(), 'Library/Application Support/Lumen');
const settingsFile = join(supportDir, 'network-settings.json');
let settings = { interfaceIp: '', targetIp: '2.255.255.255', fps: 40, enabled: true, protocol: 'artnet', addressFamily: '2', subnet: '255.0.0.0', port: 6454, autoTarget: false };
try { settings = { ...settings, ...JSON.parse(await fs.readFile(settingsFile, 'utf8')) }; }
catch { try { settings = { ...settings, ...JSON.parse(await fs.readFile(join(oldSupportDir, 'network-settings.json'), 'utf8')) }; } catch {} }
let framesSent = 0;
let lastSentAt = null;
const universes = new Map([[0, Buffer.alloc(512)]]);
const ai = aiLooks(supportDir);
const saveSettings = async (value) => { try { await fs.mkdir(supportDir, { recursive: true }); await fs.writeFile(settingsFile, JSON.stringify(value, null, 2)); } catch {} };
// Art-Net and sACN to every node, node discovery, and watching for other consoles on our universes.
// An edit-only backup Mac (licence: no output) never sends Art-Net / sACN, so it can't fight the main Mac in the venue.
// What this Mac's plan allows: without the network feature (Kinelight Pro) only the first node is sent to and OSC is off.
// Once a feature has been on while Kinelight is open it stays on until it's quit, so a plan change or an ended
// subscription never cuts light output or the remote in the middle of a show — it applies at the next launch.
const granted = new Set();
const allowed = (key) => { if (licence.featureAllowed(key)) { granted.add(key); return true; } return granted.has(key); };
const planSettings = () => (allowed('network') ? settings : { ...settings, nodes: nodesOf(settings).filter((n) => n.enabled !== false).slice(0, 1), oscEnabled: false });
// Demo licences send nothing to the lights. A Mac that was already sending on a paid plan this session keeps sending
// until it's restarted — a licence change never cuts the lights mid-show.
let paidOutput = false;
const demoOff = () => { const s = licence.planState(); if (s === 'paid') paidOutput = true; return s === 'demo' && !paidOutput; };
// Main + Backup: only the Mac that is on air sends to the lights (see peer.mjs).
let peer = null, lastFrameAt = 0;
const output = createOutput({ getSettings: () => (licence.outputAllowed() && !demoOff() && (peer ? peer.onAir : true) ? { ...planSettings(), priorityBoost: peer?.boost || 0 } : { ...settings, enabled: false }), saveSettings, universes, onSent: () => { framesSent++; lastSentAt = new Date().toISOString(); } });
const remote = createRemote({ getSettings: () => planSettings() });
// Bottle shows: the bottle girls' phone app (/bottle), their bookings and the show that's on.
const bottle = createBottle({ supportDir });
const bottlePage = new URL('./bottle.html', import.meta.url);
// App audio (Spotify and other apps out of chosen outputs): its routes come back on by themselves.
const appAudio = createAppAudio({ supportDir });
void appAudio.start();
/** The iPad & phone remote is part of Kinelight Pro: without it, the remote pages say so and its buttons do nothing. */
const proPage = (what) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kinelight</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#000;color:#f2f2f2;font:16px -apple-system,system-ui,sans-serif"><div style="text-align:center;max-width:380px;padding:24px"><div style="width:56px;height:56px;margin:0 auto 16px;border-radius:14px;background:#11140f;display:grid;place-items:center;color:#a3e635;font-size:28px">⚡</div><h1 style="font-size:21px;margin:0 0 8px">${what} is part of Kinelight Pro</h1><p style="color:#9a9a9a;line-height:1.5">Upgrade on kinelight.brnzy.co.uk → Subscriptions. This page works as soon as the Mac running Kinelight picks the new plan up.</p></div></body>`;
const remotePage = new URL('./remote.html', import.meta.url);
// The iPad app (add it to the iPad's home screen): the timeline, cues, faders, looks, FX and outputs.
const ipadPage = new URL('./ipad.html', import.meta.url), ipadIcon = new URL('./ipad-icon.png', import.meta.url);
// Only one Kinelight window drives the lights at a time — two windows sending different frames makes the lights flash.
let controller = { id: '', at: 0 };

const oflDirectory = join(tmpdir(), 'lumen-open-fixture-library');
// The Mac app sets these so the library and backups live in a writable place (its own app folder is read-only).
const projectLibrary = process.env.LUMEN_LIBRARY_FILE || new URL('../public/fixture-index.json', import.meta.url);
// Show backups: every change to the show is also saved here, in the showcontrol folder, so the show never depends on
// the browser alone (the browser keeps it per address — a different port or browser would otherwise start empty).
// show-latest.kinelight is always the newest; a dated copy is kept every 10 minutes (the newest 60). Songs and videos go
// in backups/media.
const backupDir = process.env.LUMEN_BACKUP_DIR ? process.env.LUMEN_BACKUP_DIR.replace(/\/?$/, '/') : new URL('../backups/', import.meta.url).pathname;
const mediaDir = join(backupDir, 'media');
// Shows are saved as .kinelight files (the same JSON inside). Older .json backups are still listed and opened.
const LATEST = 'show-latest.kinelight';
const SHOW_FILE = /^show-.*\.(kinelight|json)$/, DATED_FILE = /^show-\d{4}-.*\.(kinelight|json)$/;
const latestIn = (dir) => { const f = join(dir, LATEST); return existsSync(f) || !existsSync(join(dir, 'show-latest.json')) ? f : join(dir, 'show-latest.json'); };
let lastDated = 0, lastBackupAt = 0;
const safeId = (id) => /^[A-Za-z0-9_-]{1,80}$/.test(id) ? id : null;
// ---------- cloud backup: copy backups into a synced folder (Google Drive for desktop, Dropbox, iCloud Drive) ----------
let cloudLast = null;
async function cloudFolders() {
  const out = [];
  const cs = join(homedir(), 'Library/CloudStorage');
  try {
    for (const name of await fs.readdir(cs)) {
      const kind = /^GoogleDrive/i.test(name) ? 'Google Drive' : /^Dropbox/i.test(name) ? 'Dropbox' : /^OneDrive/i.test(name) ? 'OneDrive' : null;
      if (!kind) continue;
      let root = join(cs, name);
      for (const sub of ['My Drive', 'Mon Drive', 'Meine Ablage']) { try { await fs.access(join(root, sub)); root = join(root, sub); break; } catch {} }
      out.push({ kind, name: `${kind}${name.includes('-') ? ' (' + name.split('-').slice(1).join('-') + ')' : ''}`, path: root });
    }
  } catch {}
  const icloud = join(homedir(), 'Library/Mobile Documents/com~apple~CloudDocs');
  try { await fs.access(icloud); out.push({ kind: 'iCloud Drive', name: 'iCloud Drive', path: icloud }); } catch {}
  try { await fs.access(join(homedir(), 'Dropbox')); if (!out.some((o) => o.kind === 'Dropbox')) out.push({ kind: 'Dropbox', name: 'Dropbox', path: join(homedir(), 'Dropbox') }); } catch {}
  return out;
}
async function cloudCopy(body, datedName) {
  const dir = settings.cloudDir; if (!dir || settings.cloudEnabled === false) return;
  const target = join(dir, 'Kinelight Backups');
  try {
    await fs.mkdir(target, { recursive: true });
    await fs.writeFile(join(target, '.show-latest.tmp'), body); await fs.rename(join(target, '.show-latest.tmp'), join(target, LATEST));
    if (datedName) {
      await fs.writeFile(join(target, datedName), body);
      const list = (await fs.readdir(target)).filter((f) => DATED_FILE.test(f)).sort();
      for (const f of list.slice(0, Math.max(0, list.length - 200))) await fs.unlink(join(target, f)).catch(() => {});
    }
    cloudLast = { at: new Date().toISOString(), ok: true, path: target };
  } catch (error) { cloudLast = { at: new Date().toISOString(), ok: false, error: error.message, path: target }; }
}
async function listBackups() {
  const read = async (dir, where) => { try { return await Promise.all((await fs.readdir(dir)).filter((f) => SHOW_FILE.test(f)).map(async (f) => { const st = await fs.stat(join(dir, f)); return { file: f, where, savedAt: st.mtime.toISOString(), bytes: st.size }; })); } catch { return []; } };
  const local = await read(backupDir, 'mac');
  const cloud = settings.cloudDir ? [...await read(join(settings.cloudDir, 'Kinelight Backups'), 'cloud'), ...await read(join(settings.cloudDir, 'Lumen Backups'), 'cloud')] : [];
  return [...local, ...cloud].sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

async function readBody(req) { const chunks = []; for await (const c of req) chunks.push(c); return Buffer.concat(chunks); }
const lumenData = existsSync(join(supportDir, 'AvolitesFixtureLibrary')) || !existsSync(join(oldSupportDir, 'AvolitesFixtureLibrary')) ? supportDir : oldSupportDir;
const avolitesDirectory = join(lumenData, 'AvolitesFixtureLibrary');
const avolitesIndex = join(lumenData, 'avolites-index.json');
const avolitesInstaller = join(homedir(), 'Downloads/TitanFixtureLibrary.exe');
const sevenZip = join(lumenData, 'tools/7zz');
async function buildFixtureIndex() {
  try { await fs.access(join(oflDirectory, '.git')); await command('/usr/bin/git', ['-C', oflDirectory, 'pull', '--ff-only']); }
  catch { await fs.rm(oflDirectory, { recursive: true, force: true }); await command('/usr/bin/git', ['clone', '--depth', '1', 'https://github.com/OpenLightingProject/open-fixture-library.git', oflDirectory]); }
  const profiles = await buildOflIndex(oflDirectory);
  await fs.writeFile(projectLibrary, JSON.stringify(profiles)); return profiles;
}
// Update gobos needs the OFL checkout: download it the first time, then bring it up to date at most every 12 hours.
const goboDir = join(backupDir, 'gobos');
let oflPulledAt = 0;
async function ensureOfl() {
  if (!existsSync(join(oflDirectory, '.git'))) { await fs.rm(oflDirectory, { recursive: true, force: true }); await command('/usr/bin/git', ['clone', '--depth', '1', 'https://github.com/OpenLightingProject/open-fixture-library.git', oflDirectory]); oflPulledAt = Date.now(); return; }
  if (Date.now() - oflPulledAt > 12 * 3600e3) { try { await command('/usr/bin/git', ['-C', oflDirectory, 'pull', '--ff-only']); } catch {} oflPulledAt = Date.now(); }
}
// And QLC+'s fixtures and gobo pictures (only those two folders, ~30 MB), for a picture on every gobo slot.
const qlcDirectory = join(tmpdir(), 'kinelight-qlcplus');
let qlcPulledAt = 0;
async function ensureQlc() {
  if (!existsSync(join(qlcDirectory, '.git'))) {
    await fs.rm(qlcDirectory, { recursive: true, force: true });
    await command('/usr/bin/git', ['clone', '--depth', '1', '--filter=blob:none', '--sparse', 'https://github.com/mcallegari/qlcplus.git', qlcDirectory]);
    await command('/usr/bin/git', ['-C', qlcDirectory, 'sparse-checkout', 'set', 'resources/fixtures', 'resources/gobos']);
    qlcPulledAt = Date.now(); return;
  }
  if (Date.now() - qlcPulledAt > 12 * 3600e3) { try { await command('/usr/bin/git', ['-C', qlcDirectory, 'pull', '--ff-only']); } catch {} qlcPulledAt = Date.now(); }
}
function command(file,args){return new Promise((resolve,reject)=>execFile(file,args,{timeout:600000,maxBuffer:16*1024*1024},(error,stdout)=>error?reject(error):resolve(stdout)))}

function xmlValue(value='') { return value.replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>'); }
async function buildAvolitesIndex() {
  await fs.access(avolitesInstaller); await fs.access(sevenZip);
  await fs.rm(avolitesDirectory,{recursive:true,force:true}); await fs.mkdir(avolitesDirectory,{recursive:true});
  await command(sevenZip,['x',avolitesInstaller,`-o${avolitesDirectory}`,'-y','-ir!*.d4','-ir!*.D4']);
  return indexAvolites();
}

/**
 * A channel's functions in an Avolites personality ("Open 0~9", "Gobo 3 Shake 70~79", "Rotate CW Fast>Slow 128~189")
 * as labelled DMX ranges, so Kinelight can show proper gobo, prism and rotation controls. 16-bit values become 8-bit.
 */
function d4Ranges(body, size, attr) {
  const out = [];
  for (const fn of body.matchAll(/<Function\s+([^>]*?)\/?>/gi)) {
    const dmx = attr(fn[1], 'Dmx'); if (!dmx) continue;
    let [a, b] = dmx.split('~').map(Number); if (!Number.isFinite(a)) continue; if (!Number.isFinite(b)) b = a;
    if (size > 1 || a > 255 || b > 255) { a = a >> 8; b = b >> 8; }
    const l = (attr(fn[1], 'Name') || attr(fn[1], 'ID') || `${a}–${b}`).replace(/\s+/g, ' ').trim(), lc = l.toLowerCase();
    if (/^raw\s*dmx/.test(lc)) continue;
    const t = /shake|wobble|scratch/.test(lc) ? 'shake'
      : /index|angle|position|°|deg/.test(lc) && !/(fast|slow)/.test(lc) ? 'index'
      : /rot|spin|stop|turn|\bcw\b|ccw|scroll/.test(lc) ? 'rotate'
      : /^open|no gobo|white/.test(lc) ? 'open'
      : /strobe|pulse|flash|random/.test(lc) ? 'strobe'
      : /closed|blackout/.test(lc) ? 'closed'
      : /prism|facet/.test(lc) ? 'prism'
      : /gobo|slot|colou?r|frost|effect|anim|red|blue|green|yellow|magenta|cyan|orange|pink|purple|ctb|cto|uv/.test(lc) ? 'slot' : 'other';
    const r = { d: [Math.min(a, b), Math.max(a, b)], t, l: l.slice(0, 48) };
    const n = lc.match(/(?:gobo|slot)\s*(\d+)/); if (n && (t === 'slot' || t === 'shake')) r.n = Number(n[1]);
    if (!out.some((o) => o.d[0] === r.d[0] && o.d[1] === r.d[1] && o.l === r.l)) out.push(r);
  }
  out.sort((x, y) => x.d[0] - y.d[0]);
  return out.length >= 2 ? out : null;
}

/** Read the extracted Avolites personalities into Kinelight's library (with each channel's DMX ranges). */
async function indexAvolites() {
  const roots=await fs.readdir(avolitesDirectory,{withFileTypes:true}),files=[];
  for(const root of roots){const folder=join(avolitesDirectory,root.name);if(root.isDirectory()){for(const name of await fs.readdir(folder))if(/\.d4$/i.test(name))files.push(join(folder,name))}else if(/\.d4$/i.test(root.name))files.push(folder)}
  const profiles=[];
  for(const file of files){try{const source=await fs.readFile(file,'utf8'),fixture=source.match(/<Fixture\s+([^>]+)>/i);if(!fixture)continue;const attr=(text,key)=>xmlValue(text.match(new RegExp(`${key}="([^"]*)"`,'i'))?.[1]||'');const manufacturer=attr(fixture[1],'Company')||'Unknown',name=attr(fixture[1],'Name')||file.split('/').pop().replace(/\.d4$/i,''),shortName=attr(fixture[1],'ShortName')||name,attributes=new Map();for(const match of source.matchAll(/<Attribute\s+([^>]+)>([\s\S]*?)<\/Attribute>/gi)){const id=attr(match[1],'ID'),functions=new Map();for(const fn of match[2].matchAll(/<Function\s+([^>]+)\/>/gi))functions.set(attr(fn[1],'ID'),Number(attr(fn[1],'Dmx').split('~')[0])||0);attributes.set(id,{name:attr(match[1],'Name')||id,size:Number(attr(match[1],'Size'))||1,locate:attr(match[2].match(/<Locate\s+([^>]+)\/>/i)?.[1]||'','Locate'),functions,ranges:d4Ranges(match[2],Number(attr(match[1],'Size'))||1,attr)})}const ranges={};const modes=[];for(const match of source.matchAll(/<Mode\s+([^>]+)>([\s\S]*?)<\/Mode>/gi)){const channels=Number(attr(match[1],'Channels'))||0,channelNames=Array(channels).fill(''),homeValues=Array(channels).fill(0);for(const include of match[2].matchAll(/<Attribute\s+([^>]+)\/>/gi)){const id=attr(include[1],'ID'),meta=attributes.get(id)||{name:id,size:1,locate:'',functions:new Map()},offsets=attr(include[1],'ChannelOffset').split(',').map(Number).filter(Boolean),label=meta.name.toLowerCase();let value=0;if((label.includes('pan')||label.includes('tilt'))&&!/spin|rotat|endless|infinite|continu/.test(label))value=meta.size>1?32768:128;else if(label.includes('dimmer')||label.includes('intensity'))value=0;else{const parts=meta.locate.split(':');if(parts.length>1&&Number(parts[1])<=100)value=Math.round((Number(parts[1])/100)*(meta.size>1?65535:255));else value=meta.functions.get(parts[0])||0}if(meta.ranges&&!ranges[meta.name])ranges[meta.name]=meta.ranges;offsets.forEach((offset,index)=>{if(offset<=channels){channelNames[offset-1]=meta.name+(index?' Fine':'');homeValues[offset-1]=offsets.length>1?(index===0?(value>>8)&255:value&255):Math.min(255,value)}})}modes.push({name:attr(match[1],'Name')||`${channels} channel`,shortName:attr(match[1],'Name')||`${channels}ch`,channels,channelNames:channelNames.map((value,index)=>value||`Channel ${index+1}`),homeValues})}if(modes.length)profiles.push({manufacturerKey:`avolites-${manufacturer.toLowerCase().replace(/[^a-z0-9]+/g,'-')}`,fixtureKey:file.split('/').pop().replace(/\.d4$/i,''),manufacturer,name,shortName,categories:['Avolites'],modes,channels:modes[0].channelNames,source:'Avolites',rangesV:1,...(Object.keys(ranges).length?{ranges}:{})})}catch{}}
  profiles.sort((a,b)=>a.manufacturer.localeCompare(b.manufacturer)||a.name.localeCompare(b.name));await fs.writeFile(avolitesIndex,JSON.stringify(profiles));return profiles;
}

function ping(host, wait = 1000) {
  return new Promise((resolve) => execFile('/sbin/ping', ['-c', '1', '-W', String(wait), host], { timeout: wait + 800 }, (error, stdout = '') => {
    const match = stdout.match(/time[=<]([\d.]+)\s*ms/i);
    resolve({ reachable: !error && !!match, ms: match ? Number(match[1]) : null });
  }));
}

/** A request from this Mac itself (the app's own window), not the iPad or another computer. */
const isLocal = (req) => /^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(req.socket.remoteAddress || '');
/** Folders chosen with Disk → Collate this session (the only places /save-to writes). */
const chosenDirs = new Set();
/** Disk: the show folder (kept in its own file so saving the network settings can't undo it). */
const diskFile = join(supportDir, 'disk.json');
const disk = { folder: '', queue: Promise.resolve() };
try { disk.folder = JSON.parse(await fs.readFile(diskFile, 'utf8')).folder || ''; } catch {}
const saveDisk = async () => { try { await fs.mkdir(supportDir, { recursive: true }); await fs.writeFile(diskFile, JSON.stringify({ folder: disk.folder }, null, 2)); } catch {} };
// Spotify's AppleScript dictionary: play, pause, playpause, next track, previous track, play track "<uri>" [in context
// "<uri>"], sound volume (0–100), shuffling, repeating, player position, player state, current track. Each entry is one
// fixed script (shown on Settings › Spotify AppleScript); values are checked before they go in.
const SPOTIFY_URI = /^spotify:(?:user:[A-Za-z0-9._-]+:)?(track|album|playlist|artist|episode|show):[A-Za-z0-9]+$/;
function spotifyUri(v) {
  const t = String(v || '').trim();
  const m = /open\.spotify\.com\/(?:intl-[a-z-]+\/)?(track|album|playlist|artist|episode|show)\/([A-Za-z0-9]+)/.exec(t);
  const u = m ? `spotify:${m[1]}:${m[2]}` : t;
  return SPOTIFY_URI.test(u) ? u : null;
}
function spotifyArgs(a) {
  const out = {};
  if (a.uri != null) { out.uri = spotifyUri(a.uri); if (!out.uri) return { error: 'That isn’t a Spotify link — copy it from Spotify (Share › Copy link)' }; }
  if (a.track != null && a.track !== '') { out.track = spotifyUri(a.track); if (!out.track) return { error: 'That isn’t a Spotify track link' }; }
  if (a.volume != null) out.volume = Math.max(0, Math.min(100, Math.round(Number(a.volume) || 0)));
  if (a.seconds != null) out.seconds = Math.max(0, Math.min(600, Number(a.seconds) || 0));
  if (a.on != null) out.on = !!a.on;
  if (a.position != null) out.position = Math.max(0, Number(a.position) || 0);
  return out;
}
// Which app: "Spotify" usually, but it can be another copy (e.g. "Spotify Old") — chosen on Settings.
const SPOTIFY_APP = /^[A-Za-z0-9 ._()\-]{1,60}$/;
let spApp = 'Spotify';
const SP = (body) => `tell application "${spApp}"\n${body}\nend tell`;
const fadeScript = (to, seconds, then = '') => SP(`set v0 to sound volume\nset n to ${Math.max(1, Math.round(seconds * 10))}\nrepeat with i from 1 to n\n  set sound volume to (v0 + (${to} - v0) * i / n) as integer\n  delay ${seconds > 0 ? (seconds / Math.max(1, Math.round(seconds * 10))).toFixed(3) : 0}\nend repeat${then}`);
const SPOTIFY = {
  open: { name: 'Open Spotify', what: 'Opens Spotify (and brings it to the front)', script: () => `tell application "${spApp}" to activate` },
  play: { name: 'Play / resume', what: 'Carries on playing what Spotify has loaded', script: () => SP('play') },
  pause: { name: 'Pause', what: 'Pauses Spotify', script: () => SP('pause') },
  playpause: { name: 'Play / pause', what: 'Toggles between playing and paused', script: () => SP('playpause') },
  next: { name: 'Next track', what: 'Skips to the next track', script: () => SP('next track') },
  previous: { name: 'Previous track', what: 'Goes back to the previous track', script: () => SP('previous track') },
  playUri: { name: 'Play a playlist, album or track', what: 'Starts playing a Spotify link (a playlist, album, artist or track) from the top', args: ['uri'], sample: { uri: 'spotify:playlist:37i9dQZF1DXcBWIGoYBM5M' }, script: (a) => SP(`play track "${a.uri}"`) },
  playInContext: { name: 'Play a track in a playlist', what: 'Plays one track, carrying on through the playlist it’s in', args: ['track', 'uri'], sample: { track: 'spotify:track:4uLU6hMCjMI75M1A2tKUQC', uri: 'spotify:playlist:37i9dQZF1DXcBWIGoYBM5M' }, script: (a) => SP(a.track ? `play track "${a.track}" in context "${a.uri}"` : `play track "${a.uri}"`) },
  volume: { name: 'Set volume', what: 'Sets Spotify’s own volume (0–100) straight away', args: ['volume'], sample: { volume: 80 }, script: (a) => SP(`set sound volume to ${a.volume ?? 80}`) },
  fade: { name: 'Fade volume', what: 'Fades Spotify’s volume to a level over a number of seconds', args: ['volume', 'seconds'], sample: { volume: 30, seconds: 5 }, long: true, script: (a) => fadeScript(a.volume ?? 0, a.seconds ?? 5) },
  // Fades right down to 0 and pauses — the volume stays at 0 (putting it back made it blast out at full as it paused).
  fadeStop: { name: 'Fade out and stop', what: 'Fades to silence over a number of seconds and pauses (the volume stays at 0 — fade it back up with Play and fade in)', args: ['seconds'], sample: { seconds: 5 }, long: true, script: (a) => fadeScript(0, a.seconds ?? 5, '\nset sound volume to 0\npause\nset sound volume to 0') },
  fadeIn: { name: 'Play and fade in', what: 'Starts playing (a link, or what’s loaded) from silence and fades up to a level', args: ['uri', 'volume', 'seconds'], sample: { volume: 80, seconds: 5 }, long: true, script: (a) => SP(`set sound volume to 0\n${a.uri ? `play track "${a.uri}"` : 'play'}\nset n to ${Math.max(1, Math.round((a.seconds ?? 5) * 10))}\nrepeat with i from 1 to n\n  set sound volume to ((${a.volume ?? 80}) * i / n) as integer\n  delay ${((a.seconds ?? 5) / Math.max(1, Math.round((a.seconds ?? 5) * 10))).toFixed(3)}\nend repeat`) },
  shuffle: { name: 'Shuffle on / off', what: 'Turns shuffle on or off', args: ['on'], sample: { on: true }, script: (a) => SP(`set shuffling to ${a.on ? 'true' : 'false'}`) },
  repeat: { name: 'Repeat on / off', what: 'Turns repeat on or off', args: ['on'], sample: { on: true }, script: (a) => SP(`set repeating to ${a.on ? 'true' : 'false'}`) },
  position: { name: 'Jump to a point', what: 'Jumps to a number of seconds into the current track', args: ['position'], sample: { position: 30 }, script: (a) => SP(`set player position to ${a.position ?? 0}`) },
};
// Spotify must never keep the screen: GO (Space) has to land in Kinelight, not in Spotify. Two things see to that.
// 1. Each script hands the screen back to the app that was in front (below) — but Spotify can come forward after the
//    script has finished (it takes a few seconds to open), and once it is in front it would be handed back to itself.
// 2. So for a while after every Spotify step a watch runs: whenever Spotify is the app in front, Kinelight is put back
//    in front — up to four times, then it gives way (someone really wants Spotify).
/** The Mac app this bridge runs inside, when it does (…/Kinelight.app): the app the screen is handed back to. */
const KL_APP = (() => { const m = /^(.*?\.app)\/Contents\//.exec(process.execPath || ''); return m && /kinelight/i.test(basename(m[1])) ? m[1] : ''; })();
/** Run from a browser instead (no Kinelight.app): the app that was last in front when a Spotify step ran, if it wasn't Spotify. */
let lastFront = '';
const asText = (s) => String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
function frontWatch() {
  const back = KL_APP ? `do shell script "/usr/bin/open -a " & quoted form of "${asText(KL_APP)}"` : lastFront ? 'tell application klFront to activate' : '';
  if (!back) return '';
  return [
    ...(KL_APP ? [] : [`set klFront to "${asText(lastFront)}"`]),
    'set handed to 0',
    'repeat with i from 1 to 100',
    '  try',
    `    if (path to frontmost application as text) contains "${spApp}.app" then`,
    `      ${back}`,
    '      set handed to handed + 1',
    '      delay 0.6',
    '    end if',
    '  end try',
    '  if handed > 3 then exit repeat',
    '  if i < 51 then',
    '    delay 0.1',
    '  else',
    '    delay 0.2',
    '  end if',
    'end repeat',
  ].join('\n');
}
let frontWatcher = null;
/** Start the watch (about 15 s; a new Spotify step starts it afresh). */
function watchFront() {
  const script = frontWatch(); if (!script) return;
  try { frontWatcher?.kill(); } catch { /* already finished */ }
  frontWatcher = execFile('osascript', ['-e', script], { timeout: 25000 }, () => {});
}
/** Run a Spotify script and hand the screen back to the app that was in front (Kinelight): straight after the first
 *  thing it does (which may open Spotify), and again at the end. It answers with the app that was in front. */
function backToApp(script) {
  const lines = script.split('\n');
  const at = lines.findIndex((l) => /^(play|pause|playpause|next track|previous track|set |activate)/.test(l.trim()));
  const back = 'try\n  tell application frontApp to activate\nend try';
  if (lines[0].includes(' to activate')) return `set frontApp to (path to frontmost application as text)\n${script}\ndelay 1.2\n${back}\nreturn frontApp`;
  if (at > 0) lines.splice(at + 1, 0, 'end tell', back, `tell application "${spApp}"`);
  return `set frontApp to (path to frontmost application as text)\n${lines.join('\n')}\n${back}\nreturn frontApp`;
}
const SPOTIFY_STATE = () => `if application "${spApp}" is running then
  tell application "${spApp}"
    set s to (player state as string)
    set v to sound volume
    set p to player position
    set nm to "" 
    set ar to ""
    set du to 0
    set u to ""
    try
      set t to current track
      set nm to name of t
      set ar to artist of t
      set du to duration of t
      set u to spotify url of t
    end try
    return s & linefeed & v & linefeed & p & linefeed & nm & linefeed & ar & linefeed & du & linefeed & u & linefeed & (shuffling as string) & linefeed & (repeating as string)
  end tell
else
  return "notrunning"
end if`;
let appVersion = ''; try { appVersion = JSON.parse(await fs.readFile(new URL('../package.json', import.meta.url), 'utf8')).version || ''; } catch {}
peer = createPeer({ getSettings: () => settings, saveSettings, port: PORT, ping, nodesOf, backupDir, mediaDir, latestName: LATEST, uiAgeMs: () => (lastFrameAt ? Date.now() - lastFrameAt : 1e9), version: appVersion, sendingFrom: (ip) => { const now = Date.now(); return output.report().others.some((o) => o.ip === ip && now - o.at < 450); } });
void peer.loadSaved();
function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, X-Lumen-Client, X-Lumen-Pin, X-Bottle-Token', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' });
  res.end(JSON.stringify(value));
}

createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return json(res, 200, {});
  if (req.url.startsWith('/bottle')) { try { if (await bottle.handle(req, res, { local: isLocal(req), readBody, json, page: bottlePage })) return; } catch { return json(res, 500, { error: 'Bottle shows hit a problem' }); } }
  {
    // The remote can be offered on one network only: on the others the iPad and phone pages don't answer.
    const p0 = req.url.split('?')[0];
    if (p0 === '/remote/network' && req.method === 'POST' && isLocal(req)) { let b = {}; try { b = JSON.parse((await readBody(req)).toString('utf8') || '{}'); } catch {} settings.remoteIp = typeof b.ip === 'string' ? b.ip.trim() : ''; await saveSettings(settings); remote.restart(); return json(res, 200, { ok: true, remoteIp: settings.remoteIp }); }
    if (p0 === '/remote/restart' && req.method === 'POST' && isLocal(req)) { remote.restart(); return json(res, 200, { ok: true }); }
    if (settings.remoteIp && !isLocal(req) && /^\/(ipad|remote)(\/|\.|$)/.test(p0) && p0 !== '/remote/sync') {
      const la = String(req.socket.localAddress || '').replace(/^::ffff:/, '');
      if (la !== settings.remoteIp) { res.writeHead(403, { 'Content-Type': 'text/plain' }); return res.end('The Kinelight remote is not offered on this network.'); }
    }
  }
  if (req.url.startsWith('/appaudio') && await appAudio.handle(req, res, { json, readBody, isLocal })) return;
  if (req.url.startsWith('/peer/')) { if (await peer.handlePeerOnly(req, res, { json })) return; if (await peer.handle(req, res, { json, readBody, isLocal })) return; }
  // Generated looks (Claude): status, the key (kept on this Mac), and a request.
  if (req.url === '/ai/status' && req.method === 'GET') return json(res, 200, await ai.status());
  if (req.url === '/ai/key' && req.method === 'POST') { let b = {}; try { b = JSON.parse((await readBody(req)).toString('utf8')); } catch {} return json(res, 200, await ai.setKey(b.key)); }
  if (req.url === '/ai/looks' && req.method === 'POST') { let b = {}; try { b = JSON.parse((await readBody(req)).toString('utf8')); } catch {} const r = await ai.looks(b); return json(res, r.status, r.body); }
  if (req.url === '/status' && req.method === 'GET') {
    const nodes = nodesOf(settings);
    const pings = await Promise.all(nodes.map((n) => (n.enabled !== false && n.ip && n.send === 'unicast' ? ping(n.ip) : Promise.resolve(null))));
    const firstIp = nodes.find((n, i) => pings[i])?.ip;
    const latency = pings.find(Boolean) || (firstIp ? { reachable: false, ms: null } : await ping(settings.targetIp));
    const found = output.report();
    return json(res, 200, { online: true, interfaces: interfaces(), settings: { ...settings, nodes }, latency, nodePings: Object.fromEntries(nodes.map((n, i) => [n.id, pings[i]])), framesSent, lastSentAt, controller: controller.id ? { id: controller.id, ageMs: Date.now() - controller.at } : null, discovered: found.nodes, others: found.others, remote: remote.report(), sacnSources: found.sacnSources, universes: [...universes.entries()].map(([universe,values]) => ({ universe, values:[...values] })) });
  }
  // Network monitor: every way Kinelight sends data out, in one call (polled once a second by the Network screen).
  if (req.url === '/monitor' && req.method === 'GET') {
    const nodes = nodesOf(settings);
    const pings = await Promise.all(nodes.map((n) => (n.enabled !== false && n.ip && n.send === 'unicast' ? ping(n.ip) : Promise.resolve(null))));
    const found = output.report();
    return json(res, 200, {
      at: Date.now(), uptimeS: Math.round(process.uptime()), framesSent, lastSentAt,
      controller: controller.id ? { id: controller.id, ageMs: Date.now() - controller.at } : null,
      dmx: output.stats(), pings: Object.fromEntries(nodes.map((n, i) => [n.id, pings[i]])),
      discovered: found.nodes, others: found.others, sacnSources: found.sacnSources,
      remote: remote.monitor(),
      backup: { local: lastBackupAt ? { agoMs: Date.now() - lastBackupAt, file: LATEST } : null, cloudDir: settings.cloudDir || '', cloudEnabled: settings.cloudEnabled !== false && !!settings.cloudDir, cloud: cloudLast },
      interfaces: interfaces(), remoteIp: settings.remoteIp || '',
    });
  }
  if (req.url === '/settings' && req.method === 'POST') {
    let body = ''; for await (const chunk of req) body += chunk;
    const next = JSON.parse(body || '{}');
    const before = settings.interfaceIp;
    delete next.remoteIp; delete next.peer; // Main + Backup has its own settings call
    delete next.cid; // the sACN source id stays the same for good (receivers treat a new one as a different console)
    settings = { ...settings, ...next, fps: Math.max(1, Math.min(60, Number(next.fps || settings.fps))), port: next.protocol === 'sacn' ? 5568 : 6454 };
    if (Array.isArray(next.nodes)) settings.nodes = next.nodes.slice(0, 32).map((n, i) => ({ id: String(n.id || `node-${i + 1}`), name: String(n.name || `Node ${i + 1}`).slice(0, 60), protocol: n.protocol === 'sacn' ? 'sacn' : 'artnet', send: ['unicast', 'broadcast', 'multicast'].includes(n.send) ? n.send : 'unicast', ip: String(n.ip || '').trim(), universes: (Array.isArray(n.universes) ? n.universes : []).map(Number).filter((u) => Number.isInteger(u) && u >= 0 && u < 32768), all: !!n.all, enabled: n.enabled !== false, ...(n.priority ? { priority: Math.max(1, Math.min(200, Number(n.priority))) } : {}) }));
    await saveSettings(settings);
    if (before !== settings.interfaceIp) output.reopen();
    output.resetSequence();
    return json(res, 200, { ok: true, settings: { ...settings, nodes: nodesOf(settings) } });
  }
  // Phone remote: the page itself, what it shows, and its buttons. The Kinelight window syncs with /remote/sync.
  // Account & licence — only from this Mac (never from the phone / iPad on the network).
  if (req.url.startsWith('/licence')) {
    const ip = String(req.socket.remoteAddress || '');
    if (!/^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(ip)) return json(res, 403, { error: 'Only from this Mac' });
    const handled = await licence.handle(req, res, new URL(req.url, 'http://127.0.0.1'), async () => { try { return JSON.parse((await readBody(req)).toString('utf8') || '{}'); } catch { return {}; } });
    if (handled !== false) return;
  }
  // The iPad page can carry a query (the phone's Timeline tab opens /ipad?embed=timeline).
  const pathOnly = req.url.split('?')[0];
  const remoteUrl = pathOnly === '/ipad' || pathOnly === '/ipad/' || req.url === '/remote' || req.url === '/remote/' || req.url.startsWith('/remote/events') || req.url === '/remote/state' || req.url === '/remote/command';
  if (remoteUrl && !allowed('phone_remote')) {
    if (req.method === 'GET' && !req.url.startsWith('/remote/events') && req.url !== '/remote/state') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(proPage(req.url.startsWith('/ipad') ? 'The iPad remote' : 'The phone remote')); }
    return json(res, 403, { error: 'The iPad & phone remote is part of Kinelight Pro' });
  }
  if ((pathOnly === '/ipad' || pathOnly === '/ipad/') && req.method === 'GET') {
    try { const html = await fs.readFile(ipadPage); res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(html); }
    catch { return json(res, 404, { error: 'ipad.html missing' }); }
  }
  if (req.url === '/ipad-icon.png' && req.method === 'GET') { try { const png = await fs.readFile(ipadIcon); res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=86400' }); return res.end(png); } catch { res.writeHead(404); return res.end(); } }
  if (req.url === '/remote.webmanifest' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/manifest+json' });
    return res.end(JSON.stringify({ name: 'Kinelight Remote', short_name: 'Kinelight', start_url: '/remote', scope: '/', display: 'standalone', orientation: 'any', background_color: '#000000', theme_color: '#000000', icons: [{ src: '/ipad-icon.png', sizes: '1024x1024', type: 'image/png', purpose: 'any' }] }));
  }
  if (req.url === '/ipad.webmanifest' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/manifest+json' });
    return res.end(JSON.stringify({ name: 'Kinelight', short_name: 'Kinelight', start_url: '/ipad', display: 'fullscreen', orientation: 'landscape', background_color: '#000000', theme_color: '#000000', icons: [{ src: '/ipad-icon.png', sizes: '1024x1024', type: 'image/png' }] }));
  }
  if ((req.url === '/remote' || req.url === '/remote/') && req.method === 'GET') {
    try { const html = await fs.readFile(remotePage); res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(html); }
    catch { return json(res, 404, { error: 'remote.html missing' }); }
  }
  if (req.url.startsWith('/remote/events') && req.method === 'GET') return remote.events(req, res);
  if (req.url === '/remote/state' && req.method === 'GET') { const r = remote.phoneState(req); return json(res, r.status, r.body); }
  if (req.url === '/remote/command' && req.method === 'POST') { const body = await readBody(req); let cmd = null; try { cmd = JSON.parse(body.toString('utf8')); } catch {} const r = remote.phoneCommand(req, cmd); return json(res, r.status, r.body); }
  if (req.url === '/remote/sync' && req.method === 'POST') {
    const body = await readBody(req); let data = {}; try { data = JSON.parse(body.toString('utf8') || '{}'); } catch {}
    const client = String(req.headers['x-lumen-client'] || '');
    // Only the window that's driving the lights runs phone and OSC commands (so a second window can't double them).
    if (client && controller.id && controller.id !== client && Date.now() - controller.at < 2500) return json(res, 200, { commands: [], last: data.after || 0, passive: true });
    return json(res, 200, remote.sync(data));
  }
  if (req.url === '/discover' && req.method === 'POST') {
    try { return json(res, 200, await output.discover(2500)); } catch (error) { return json(res, 500, { error: error.message }); }
  }
  if (req.url === '/backup' && req.method === 'POST') {
    try {
      const body = await readBody(req);
      const show = JSON.parse(body.toString('utf8'));
      if (!show || !Array.isArray(show.fixtures)) return json(res, 400, { error: 'Not a show' });
      await fs.mkdir(backupDir, { recursive: true });
      const tmp = join(backupDir, '.show-latest.tmp');
      await fs.writeFile(tmp, body); await fs.rename(tmp, join(backupDir, LATEST)); lastBackupAt = Date.now();
      peer.showSaved(body);
      const d = new Date(), pad = (n) => String(n).padStart(2, '0');
      const dated = `show-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.kinelight`;
      const makeDated = Date.now() - lastDated > 10 * 60 * 1000;
      if (makeDated) {
        lastDated = Date.now();
        await fs.writeFile(join(backupDir, dated), body);
        const list = (await fs.readdir(backupDir)).filter((f) => DATED_FILE.test(f)).sort();
        for (const f of list.slice(0, Math.max(0, list.length - 60))) await fs.unlink(join(backupDir, f)).catch(() => {});
      }
      // Cloud copy (Google Drive, Dropbox or iCloud folder on this Mac): the latest, plus the same dated versions.
      cloudCopy(body, makeDated ? dated : null);
      return json(res, 200, { ok: true });
    } catch (error) { return json(res, 500, { error: error.message }); }
  }
  if (req.url === '/cloud' && req.method === 'GET') return json(res, 200, { folders: await cloudFolders(), current: settings.cloudDir || '', enabled: settings.cloudEnabled !== false, last: cloudLast });
  if (req.url === '/backups' && req.method === 'GET') return json(res, 200, { backups: await listBackups() });
  if (req.url.startsWith('/backup-file?') && req.method === 'GET') {
    const q = new URL(req.url, 'http://x').searchParams, file = q.get('file') || '', where = q.get('where') === 'cloud' ? 'cloud' : 'mac';
    if (!/^show-[\w-]+\.(kinelight|json)$/.test(file)) return json(res, 400, { error: 'Bad name' });
    const dir = where === 'cloud' ? join(settings.cloudDir || '', 'Kinelight Backups') : backupDir;
    try { let p = join(dir, file); if (where === 'cloud' && !existsSync(p)) p = join(settings.cloudDir || '', 'Lumen Backups', file); const [text, st] = await Promise.all([fs.readFile(p, 'utf8'), fs.stat(p)]); return json(res, 200, { savedAt: st.mtime.toISOString(), show: JSON.parse(text) }); }
    catch { return json(res, 404, { error: 'Not found' }); }
  }
  // ---- Spotify, through its AppleScript dictionary (macOS). Only these fixed scripts run, with checked values.
  // The Spotify apps on this Mac (any copy, whatever it's called), for the app choice on Settings.
  if (req.url === '/spotify/apps' && req.method === 'GET') {
    execFile('/usr/bin/mdfind', ["kMDItemCFBundleIdentifier == 'com.spotify.client'"], { timeout: 5000 }, (error, out = '') => {
      const apps = [...new Set(String(out).split('\n').filter((x) => x.endsWith('.app')).map((x) => basename(x, '.app')))].filter((n) => SPOTIFY_APP.test(n));
      return json(res, 200, { apps: apps.length ? apps : ['Spotify'] });
    });
    return;
  }
  if (req.url.startsWith('/spotify/scripts') && req.method === 'GET') { const q = new URL(req.url, 'http://x').searchParams.get('app'); spApp = q && SPOTIFY_APP.test(q) ? q : 'Spotify'; }
  if (req.url.startsWith('/spotify/scripts') && req.method === 'GET') return json(res, 200, { scripts: Object.entries(SPOTIFY).map(([id, x]) => ({ id, name: x.name, what: x.what, args: x.args || [], script: x.script(x.sample || {}) })) });
  if (req.url.startsWith('/spotify/state') && req.method === 'GET') {
    { const q = new URL(req.url, 'http://x').searchParams.get('app'); spApp = q && SPOTIFY_APP.test(q) ? q : 'Spotify'; }
    execFile('osascript', ['-e', SPOTIFY_STATE()], { timeout: 4000 }, (error, out = '') => {
      if (error) return json(res, 200, { running: false, error: String(error.message || error).slice(0, 200) });
      const t = String(out).trim(); if (t === 'notrunning') return json(res, 200, { running: false });
      const [state, volume, position, name, artist, duration, url, shuffling, repeating] = t.split('\n');
      return json(res, 200, { running: true, state, volume: Number(volume), position: Number(position), track: { name, artist, duration: Number(duration) / 1000, url }, shuffling: shuffling === 'true', repeating: repeating === 'true' });
    });
    return;
  }
  if (req.url === '/spotify' && req.method === 'POST') {
    let a; try { a = JSON.parse((await readBody(req)).toString() || '{}'); } catch { return json(res, 400, { error: 'Bad request' }); }
    const x = SPOTIFY[a.action]; if (!x) return json(res, 400, { error: 'Unknown Spotify action' });
    if (a.app != null && !SPOTIFY_APP.test(String(a.app))) return json(res, 400, { error: 'That app name isn’t allowed' });
    spApp = a.app ? String(a.app) : 'Spotify';
    const args = spotifyArgs(a); if (args.error) return json(res, 400, { error: args.error });
    const wait = x.long ? Math.max(5000, (args.seconds || 0) * 1000 + 8000) : 8000;
    // Whatever was in front (Kinelight) comes back to the front afterwards, so Spotify never takes over the screen —
    // and the watch puts Kinelight back in front if Spotify comes forward later (see watchFront).
    const known = !!(KL_APP || lastFront);
    execFile('osascript', ['-e', backToApp(x.script(args))], { timeout: wait }, (_error, out = '') => {
      const front = String(out).trim();
      if (front && !front.includes(`${spApp}.app`)) lastFront = front;
      if (!known) watchFront();
    });
    if (known) watchFront();
    return json(res, 200, { ok: true });
  }
  if (req.url === '/backup-now' && req.method === 'POST') {
    // "Save a copy now": the latest backup as a dated version, here and in the cloud folder.
    try {
      const body = await fs.readFile(latestIn(backupDir));
      const d = new Date(), pad = (n) => String(n).padStart(2, '0');
      const name = `show-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.kinelight`;
      await fs.writeFile(join(backupDir, name), body); await cloudCopy(body, name);
      return json(res, 200, { ok: true, file: name, cloud: cloudLast });
    } catch (error) { return json(res, 500, { error: error.message }); }
  }
  if ((req.url === '/backup' || req.url.startsWith('/backup?')) && req.method === 'GET') {
    try { const file = latestIn(backupDir); const [text, st] = await Promise.all([fs.readFile(file, 'utf8'), fs.stat(file)]); return json(res, 200, { savedAt: st.mtime.toISOString(), show: JSON.parse(text) }); }
    catch { return json(res, 404, { error: 'No backup yet' }); }
  }
  if (req.url.startsWith('/media/')) {
    const id = safeId(decodeURIComponent(req.url.slice(7).split('?')[0]));
    if (!id) return json(res, 400, { error: 'Bad id' });
    const file = join(mediaDir, id);
    if (req.method === 'POST') {
      try { await fs.mkdir(mediaDir, { recursive: true }); const body = await readBody(req); await fs.writeFile(file + '.tmp', body); await fs.rename(file + '.tmp', file); await fs.writeFile(file + '.type', req.headers['content-type'] || 'application/octet-stream'); return json(res, 200, { ok: true, bytes: body.length }); }
      catch (error) { return json(res, 500, { error: error.message }); }
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      // The show folder chosen on Disk comes first: Media/<show>/<act>/<piece>/… is where the show's songs and videos
      // live. Kinelight's own backup copy is only the fallback (a show with no folder chosen, or a file not synced yet).
      const TYPES = { mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', aif: 'audio/aiff', aiff: 'audio/aiff', flac: 'audio/flac', ogg: 'audio/ogg', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' };
      let found = null;
      try {
        if (disk.folder && existsSync(disk.folder)) {
          let m = {}; try { m = JSON.parse(await fs.readFile(join(disk.folder, 'Media', '.kinelight-media.json'), 'utf8')); } catch {}
          const rel = (m.files || m)[id];
          if (typeof rel === 'string' && rel && !rel.split('/').includes('..')) {
            const p = join(disk.folder, rel), st = await fs.stat(p);
            if (st.isFile() && st.size > 0) found = { path: p, size: st.size, type: TYPES[p.split('.').pop().toLowerCase()] || 'application/octet-stream', from: 'show-folder' };
          }
        }
      } catch {}
      if (!found) {
        try { const st = await fs.stat(file); let type = 'application/octet-stream'; try { type = await fs.readFile(file + '.type', 'utf8'); } catch {} found = { path: file, size: st.size, type, from: 'backup' }; } catch {}
      }
      if (!found) { res.writeHead(404, { 'Access-Control-Allow-Origin': '*' }); return res.end(); }
      res.writeHead(200, { 'Content-Type': found.type, 'Content-Length': found.size, 'X-Kinelight-Media-From': found.from, 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'X-Kinelight-Media-From' });
      if (req.method === 'HEAD') return res.end();
      // Streamed, so a video of several gigabytes doesn't have to fit in memory first.
      try { await pipeline(createReadStream(found.path), res); } catch { res.destroy(); }
      return;
    }
  }
  if (req.url === '/fixtures' && req.method === 'GET') { try { const base=JSON.parse(await fs.readFile(projectLibrary,'utf8'));let avo=[];try{avo=JSON.parse(await fs.readFile(avolitesIndex,'utf8'));if(avo.length&&!avo.some((p)=>p.rangesV)){try{await fs.access(avolitesDirectory);avo=await indexAvolites()}catch{}}}catch{}return json(res,200,[...avo,...base]); } catch { return json(res, 500, { error:'Fixture library unavailable' }); } }
  if (req.url === '/gobos/update' && req.method === 'POST') { try { const b = JSON.parse((await readBody(req)).toString('utf8') || '{}'); return json(res, 200, await updateGobos({ oflDir: oflDirectory, ensureOfl, qlcDir: qlcDirectory, ensureQlc, goboDir, types: b.types })); } catch (error) { return json(res, 500, { error: error.message }); } }
  if (req.url.startsWith('/gobo-pic/') && req.method === 'GET') { const p = await goboPic(goboDir, decodeURIComponent(req.url.slice(10).split('?')[0])); if (!p) { res.writeHead(404, { 'Access-Control-Allow-Origin': '*' }); return res.end(); } res.writeHead(200, { 'Content-Type': p.type, 'Cache-Control': 'max-age=86400', 'Access-Control-Allow-Origin': '*' }); return res.end(p.body); }
  if (req.url === '/sync-library' && req.method === 'POST') { try { const profiles = await buildFixtureIndex(); return json(res, 200, { ok:true, count:profiles.length, updatedAt:new Date().toISOString() }); } catch (error) { return json(res, 500, { error:error.message }); } }
  if (req.url === '/import-avolites' && req.method === 'POST') { try { const profiles=await buildAvolitesIndex();return json(res,200,{ok:true,count:profiles.length,installer:avolitesInstaller}); } catch(error) { return json(res,500,{error:error.message}); } }
  // Whole-universe output from Kinelight's engine: { universes: { "0": [512 values], "1": [...] } }
  if ((req.url === '/frame' || req.url === '/frame?takeover=1') && req.method === 'POST') {
    let body = ''; for await (const chunk of req) body += chunk;
    lastFrameAt = Date.now();
    const client = String(req.headers['x-lumen-client'] || '');
    if (client) {
      const now = Date.now();
      if (controller.id && controller.id !== client && now - controller.at < 2500 && !req.url.endsWith('takeover=1')) return json(res, 409, { error: 'Another Kinelight window is sending to the lights', controller: controller.id });
      controller = { id: client, at: now };
    }
    const { universes: frames = {}, release = [] } = JSON.parse(body || '{}');
    for (const [key, values] of Object.entries(frames)) {
      const universe = Number(key); if (!Number.isInteger(universe) || universe < 0 || universe > 32767) continue;
      if (!universes.has(universe)) universes.set(universe, Buffer.alloc(512));
      const buffer = universes.get(universe);
      for (let i = 0; i < 512; i++) buffer[i] = Math.max(0, Math.min(255, Number(values[i]) || 0));
    }
    for (const universe of release) if (universe !== 0) universes.delete(Number(universe));
    return json(res, 200, { ok: true, universes: Object.keys(frames).length });
  }
  if (req.url === '/dmx' && req.method === 'POST') {
    let body = ''; for await (const chunk of req) body += chunk;
    const { universe = 0, address = 1, values = [] } = JSON.parse(body || '{}');
    if (!universes.has(universe)) universes.set(universe, Buffer.alloc(512));
    const buffer = universes.get(universe);
    values.slice(0, 512).forEach((value, index) => { if (address - 1 + index < 512) buffer[address - 1 + index] = Math.max(0, Math.min(255, Number(value) || 0)); });
    return json(res, 200, { ok: true, universe, address, count: values.length });
  }
  // Disk: the show folder on this Mac. Shows/<date>/… for saves, Autosaves/… and Media/<show>/<act>/<piece>/… for songs
  // and videos. Only from this Mac itself (not the iPad or the network), and only inside the chosen folder.
  if (req.url.startsWith('/disk/')) {
    if (!isLocal(req)) return json(res, 403, { error: 'Only from this Mac' });
    const u = new URL(req.url, 'http://x'), q = u.searchParams, root = disk.folder;
    if (u.pathname === '/disk/folder' && req.method === 'GET') return json(res, 200, { path: root || null, exists: !!root && existsSync(root), name: root ? basename(root) : null });
    if (u.pathname === '/disk/choose' && req.method === 'POST') {
      if (process.platform !== 'darwin') return json(res, 501, { error: 'Only on a Mac' });
      execFile('osascript', ['-e', 'activate', '-e', 'POSIX path of (choose folder with prompt "Choose the show folder — Kinelight saves shows, autosaves and media in here")'], { timeout: 10 * 60 * 1000 }, async (error, out) => {
        if (error) return json(res, 200, { cancelled: true });
        const dir = resolvePath(String(out).trim());
        disk.folder = dir; await saveDisk();
        for (const sub of ['Shows', 'Autosaves', 'Media', 'Venues']) await fs.mkdir(join(dir, sub), { recursive: true }).catch(() => {});
        json(res, 200, { path: dir, name: basename(dir) });
      });
      return;
    }
    if (!root || !existsSync(root)) return json(res, 409, { error: 'Choose a show folder first' });
    /** A path inside the show folder from parts sent by the app (each part a plain name). */
    const inside = (rel) => {
      const parts = String(rel || '').split('/').map((p) => p.replace(/[\\:*?"<>|]/g, '-').trim()).filter((p) => p && p !== '.' && p !== '..');
      return join(root, ...parts);
    };
    // Where each song / video is in Media (media id → path), so renames and moves follow it instead of copying again.
    const manFile = join(root, 'Media', '.kinelight-media.json');
    // { files: { id: path }, prod: { id: show id } } — older lists were just { id: path }.
    const loadMan = async () => { let m = {}; try { m = JSON.parse(await fs.readFile(manFile, 'utf8')); } catch {} if (!m.files) m = { files: m, prod: {} }; m.prod ||= {}; return m; };
    const saveMan = async (m) => { await fs.mkdir(join(root, 'Media'), { recursive: true }); await fs.writeFile(manFile + '.tmp', JSON.stringify(m, null, 1)); await fs.rename(manFile + '.tmp', manFile); };
    /** A free name for `target` (adds " (2)", " (3)"… before the extension if it's taken). */
    const freeName = (target) => { let t = target, n = 2; while (existsSync(t)) { const dot = target.lastIndexOf('.'); t = dot > target.lastIndexOf('/') ? `${target.slice(0, dot)} (${n})${target.slice(dot)}` : `${target} (${n})`; n++; } return t; };
    const relOf = (abs) => abs.slice(root.length + 1);
    if (u.pathname === '/disk/sync' && req.method === 'POST') {
      // The app sends where every file should be now; files already in the folder are moved there (show, act or piece
      // renamed, pieces reordered or moved), files not there yet are listed so the app can send them.
      let want = [], shows = null;
      try { const b = JSON.parse((await readBody(req)).toString('utf8')); want = b.files || []; shows = Array.isArray(b.shows) ? b.shows.map(String) : null; } catch { return json(res, 400, { error: 'Bad list' }); }
      return disk.queue = disk.queue.then(async () => {
        const all = await loadMan(), man = all.files; let moved = 0, deleted = 0; const missing = [];
        for (const w of want) if (w.show != null) all.prod[String(w.id)] = String(w.show);
        const todo = [];
        for (const w of want) {
          const id = String(w.id || ''), target = inside(w.rel); if (!id || !target.startsWith(join(root, 'Media') + '/')) continue;
          const cur = man[id] ? inside(man[id]) : null;
          if (cur && cur !== target && existsSync(cur)) todo.push({ id, cur, target });
          else if (cur && cur === target && existsSync(cur)) continue;
          else if (existsSync(target)) man[id] = relOf(target); // already there (collated before this list existed)
          else {
            let bytes = Number(w.bytes) || 0;
            if (!bytes) { try { bytes = (await fs.stat(join(mediaDir, id))).size; } catch {} }
            missing.push({ id, target, bytes });
          }
        }
        // Files copied in before Kinelight kept this list (or whose entry was lost) are found by their name and size
        // and moved like any other — never copied a second time.
        const walkMedia = async () => {
          const out = [];
          const walk = async (dir) => {
            let entries = []; try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
            for (const e of entries) {
              if (e.name.startsWith('.')) continue;
              const p = join(dir, e.name);
              if (e.isDirectory()) await walk(p);
              else if (e.isFile()) { try { out.push({ abs: p, size: (await fs.stat(p)).size, base: e.name }); } catch {} }
            }
          };
          await walk(join(root, 'Media'));
          return out;
        };
        if (missing.some((m) => m.bytes > 0)) {
          const onDisk = await walkMedia();
          const claimed = new Set([...Object.values(man).map((r) => inside(r)), ...todo.map((t) => t.cur)]);
          for (const m of [...missing]) {
            if (!m.bytes) continue;
            const free = onDisk.filter((f) => f.size === m.bytes && !claimed.has(f.abs));
            const hit = free.find((f) => f.base === basename(m.target)) || (free.length === 1 ? free[0] : null);
            if (!hit) continue;
            claimed.add(hit.abs); missing.splice(missing.indexOf(m), 1);
            if (hit.abs === m.target) man[m.id] = relOf(m.target); else todo.push({ id: m.id, cur: hit.abs, target: m.target });
          }
        }
        // Two steps (out of the way, then into place) so swapping two pieces never trips over itself.
        const tmp = join(root, 'Media', '.moving');
        if (todo.length) await fs.mkdir(tmp, { recursive: true });
        for (const m of todo) { m.tmp = join(tmp, m.id.replace(/[^a-z0-9_-]/gi, '_')); await fs.rename(m.cur, m.tmp); }
        for (const m of todo) {
          await fs.mkdir(join(m.target, '..'), { recursive: true });
          const t = freeName(m.target);
          await fs.rename(m.tmp, t); man[m.id] = relOf(t); moved++;
        }
        await fs.rm(tmp, { recursive: true, force: true }).catch(() => {});
        // Still not in the folder but in Kinelight's own backups on this Mac: copy it straight across here (much faster
        // than sending a big video back through the browser).
        for (const m of [...missing]) {
          const src = join(mediaDir, m.id.replace(/[^a-z0-9_-]/gi, ''));
          if (!existsSync(src)) continue;
          try { await fs.mkdir(join(m.target, '..'), { recursive: true }); const t = freeName(m.target); await fs.copyFile(src, t); man[m.id] = relOf(t); missing.splice(missing.indexOf(m), 1); } catch {}
        }
        // A piece or act deleted (or a song / video taken off a piece): its files go to "Deleted media", in the same
        // show / act / piece folders, so nothing is lost. Only for shows still in this show file — opening a
        // different show file never moves another show's media.
        if (shows) {
          const wanted = new Set(want.map((w) => String(w.id)));
          for (const [id, rel] of Object.entries(man)) {
            if (wanted.has(id) || !shows.includes(all.prod[id])) continue;
            const cur = inside(rel);
            if (existsSync(cur) && rel.startsWith('Media/')) {
              const t = freeName(join(root, 'Deleted media', rel.slice('Media/'.length)));
              await fs.mkdir(join(t, '..'), { recursive: true }); await fs.rename(cur, t); deleted++;
            }
            delete man[id]; delete all.prod[id];
          }
        }
        // Leftover copies of a file that's already in its right place (same name and size, not on the list) go to
        // Deleted media, so each piece's folder holds one of each.
        {
          const managed = new Set(Object.values(man).map((r) => inside(r)));
          const onDisk = await walkMedia();
          const keep = new Map(onDisk.filter((f) => managed.has(f.abs)).map((f) => [`${f.base}|${f.size}`, f.abs]));
          for (const f of onDisk) {
            if (managed.has(f.abs) || !keep.has(`${f.base}|${f.size}`)) continue;
            const t = freeName(join(root, 'Deleted media', 'Duplicates', relOf(f.abs).slice('Media/'.length)));
            await fs.mkdir(join(t, '..'), { recursive: true }); await fs.rename(f.abs, t); deleted++;
          }
        }
        // Tidy up: folders left empty by a rename or a move go.
        const prune = async (dir) => {
          let entries = []; try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return false; }
          let empty = true;
          for (const e of entries) {
            if (e.isDirectory()) { if (!(await prune(join(dir, e.name)))) empty = false; }
            else if (e.name === '.DS_Store') await fs.unlink(join(dir, e.name)).catch(() => {});
            else empty = false;
          }
          if (empty && dir !== join(root, 'Media')) { await fs.rmdir(dir).catch(() => {}); return true; }
          return empty;
        };
        await prune(join(root, 'Media'));
        await saveMan(all);
        json(res, 200, { ok: true, moved, deleted, missing: missing.map((m) => m.id) });
      }).catch((error) => json(res, 500, { error: error.message }));
    }
    // Venues: Venues/<name>/<name>.kinelight-venue — the stage, bars, lights, patch, universes and output set-up.
    const venueName = (n) => (basename(String(n || '')).replace(/[\\/:*?"<>|]/g, '-').trim() || 'Venue').slice(0, 80);
    const venueFile = (n) => join(root, 'Venues', venueName(n), `${venueName(n)}.kinelight-venue`);
    if (u.pathname === '/disk/venue' && req.method === 'POST') {
      try {
        const body = await readBody(req); JSON.parse(body.toString('utf8'));
        const f = venueFile(q.get('name')); await fs.mkdir(join(f, '..'), { recursive: true });
        if (existsSync(f)) await fs.copyFile(f, f.replace(/\.kinelight-venue$/, ' (previous).kinelight-venue')).catch(() => {});
        await fs.writeFile(f + '.tmp', body); await fs.rename(f + '.tmp', f);
        return json(res, 200, { ok: true, rel: relOf(f) });
      } catch (error) { return json(res, 500, { error: error.message }); }
    }
    if (u.pathname === '/disk/venue' && req.method === 'GET') {
      try { return json(res, 200, JSON.parse(await fs.readFile(venueFile(q.get('name')), 'utf8'))); } catch { return json(res, 404, { error: 'Venue not found' }); }
    }
    if (u.pathname === '/disk/venues' && req.method === 'GET') {
      const out = [];
      let dirs = []; try { dirs = await fs.readdir(join(root, 'Venues'), { withFileTypes: true }); } catch {}
      for (const d of dirs) {
        if (!d.isDirectory()) continue;
        const f = venueFile(d.name); if (!existsSync(f)) continue;
        try { const st = await fs.stat(f), v = JSON.parse(await fs.readFile(f, 'utf8')); out.push({ name: v.name || d.name, folder: d.name, savedAt: st.mtime.toISOString(), fixtures: v.data?.fixtures?.length || 0, universes: v.data?.universes?.length || 0, trusses: v.data?.trusses?.length || 0, stage: v.data?.stage || null }); } catch {}
      }
      return json(res, 200, { venues: out.sort((a, b) => a.name.localeCompare(b.name)) });
    }
    // Media tab: where each file is and its size, and how much is in Deleted media.
    if (u.pathname === '/disk/manifest' && req.method === 'GET') {
      const m = await loadMan(), files = {};
      for (const [id, rel] of Object.entries(m.files)) { try { const st = await fs.stat(inside(rel)); files[id] = { rel, bytes: st.size }; } catch { files[id] = { rel, bytes: 0, gone: true }; } }
      let deleted = 0;
      const count = async (dir) => { let e = []; try { e = await fs.readdir(dir, { withFileTypes: true }); } catch { return; } for (const x of e) { if (x.isDirectory()) await count(join(dir, x.name)); else if (!x.name.startsWith('.')) deleted++; } };
      await count(join(root, 'Deleted media'));
      return json(res, 200, { files, deleted });
    }
    // Remove one file from the show folder's Media: it goes to Deleted media (same folders), never deleted.
    if (u.pathname === '/disk/trash' && req.method === 'POST') {
      const id = q.get('id') || '';
      return disk.queue = disk.queue.then(async () => {
        const m = await loadMan(), rel = m.files[id];
        if (rel && rel.startsWith('Media/') && existsSync(inside(rel))) { const t = freeName(join(root, 'Deleted media', rel.slice('Media/'.length))); await fs.mkdir(join(t, '..'), { recursive: true }); await fs.rename(inside(rel), t); }
        delete m.files[id]; delete m.prod[id]; await saveMan(m);
        json(res, 200, { ok: true });
      }).catch((error) => json(res, 500, { error: error.message }));
    }
    if (u.pathname === '/disk/save' && req.method === 'POST') {
      const kind = q.get('kind') === 'autosave' ? 'Autosaves' : 'Shows';
      const name = (basename(q.get('name') || 'Show').replace(/[\\/:*?"<>|]/g, '-').trim() || 'Show').replace(/\.kinelight$/i, '') + '.kinelight';
      const d = new Date(), p2 = (n) => String(n).padStart(2, '0'), day = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
      const dir = kind === 'Shows' ? join(root, 'Shows', day) : join(root, 'Autosaves');
      try {
        await fs.mkdir(dir, { recursive: true });
        const target = join(dir, name), body = await readBody(req);
        JSON.parse(body.toString('utf8'));
        await fs.writeFile(target + '.tmp', body); await fs.rename(target + '.tmp', target);
        if (kind === 'Autosaves') { const list = (await fs.readdir(dir)).filter((f) => f.endsWith('.kinelight')).sort(); for (const f of list.slice(0, Math.max(0, list.length - 100))) await fs.unlink(join(dir, f)).catch(() => {}); }
        return json(res, 200, { ok: true, path: target, rel: target.slice(root.length + 1) });
      } catch (error) { return json(res, 500, { error: error.message }); }
    }
    if (u.pathname === '/disk/list' && req.method === 'GET') {
      const out = [];
      const walk = async (dir, depth, where) => {
        let entries = []; try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
        for (const e of entries) {
          const p = join(dir, e.name);
          if (e.isDirectory() && depth > 0) await walk(p, depth - 1, where);
          else if (e.isFile() && /\.(kinelight|lumen\.json)$/i.test(e.name)) { const st = await fs.stat(p); out.push({ rel: p.slice(root.length + 1), name: e.name.replace(/\.kinelight$/i, ''), where, savedAt: st.mtime.toISOString(), bytes: st.size }); }
        }
      };
      await walk(join(root, 'Shows'), 2, 'shows'); await walk(join(root, 'Autosaves'), 1, 'autosave');
      return json(res, 200, { files: out.sort((a, b) => b.savedAt.localeCompare(a.savedAt)) });
    }
    if (u.pathname === '/disk/file' && req.method === 'GET') {
      try { const p = inside(q.get('rel')); const text = await fs.readFile(p, 'utf8'); return json(res, 200, { name: basename(p), data: JSON.parse(text) }); }
      catch { return json(res, 404, { error: 'Could not open that show' }); }
    }
    if (u.pathname === '/disk/media' && req.method === 'HEAD') {
      try { const st = await fs.stat(join(inside(q.get('dir')), basename(q.get('name') || ''))); res.writeHead(200, { 'Content-Length': 0, 'X-Size': st.size, 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'X-Size' }); } catch { res.writeHead(404, { 'Access-Control-Allow-Origin': '*' }); }
      return res.end();
    }
    if (u.pathname === '/disk/media' && req.method === 'POST') {
      const dir = inside(q.get('dir')), name = basename(q.get('name') || 'file').replace(/[\\/:*?"<>|]/g, '-');
      const size = Number(req.headers['content-length'] || -1), target = join(dir, name);
      try {
        await fs.mkdir(dir, { recursive: true });
        // The same file already there (same size): leave it.
        const id = q.get('id');
        const remember = async () => { if (id) await (disk.queue = disk.queue.then(async () => { const m = await loadMan(); m.files[id] = relOf(target); if (q.get('show')) m.prod[id] = q.get('show'); await saveMan(m); })); };
        try { const st = await fs.stat(target); if (st.size === size) { req.resume(); await remember(); return json(res, 200, { ok: true, skipped: true, path: target }); } } catch {}
        await pipeline(req, createWriteStream(target + '.part')); await fs.rename(target + '.part', target);
        await remember();
        return json(res, 200, { ok: true, path: target });
      } catch (error) { return json(res, 500, { error: error.message }); }
    }
    if (u.pathname === '/disk/reveal' && req.method === 'POST') { execFile('open', q.get('rel') ? ['-R', inside(q.get('rel'))] : [root], () => {}); return json(res, 200, { ok: true }); }
    return json(res, 404, { error: 'Not found' });
  }
  // Disk → Collate: choose a folder with the Mac's own Finder dialog, then save the collated show into it.
  // Only from this Mac (not the iPad or the network), and only into a folder chosen here this session.
  if (req.url === '/choose-folder' && req.method === 'POST') {
    if (!isLocal(req)) return json(res, 403, { error: 'Only from this Mac' });
    if (process.platform !== 'darwin') return json(res, 501, { error: 'Only on a Mac' });
    execFile('osascript', ['-e', 'activate', '-e', 'POSIX path of (choose folder with prompt "Choose where to save the collated show")'], { timeout: 10 * 60 * 1000 }, (error, out) => {
      if (error) return json(res, 200, { cancelled: true });
      const dir = resolvePath(String(out).trim()); chosenDirs.add(dir);
      json(res, 200, { path: dir, name: basename(dir) });
    });
    return;
  }
  if (req.url.startsWith('/save-to?') && req.method === 'POST') {
    if (!isLocal(req)) return json(res, 403, { error: 'Only from this Mac' });
    const q = new URL(req.url, 'http://x').searchParams, dir = resolvePath(q.get('dir') || '');
    const name = basename(q.get('name') || '').replace(/[/\\:]/g, '-');
    if (!chosenDirs.has(dir)) return json(res, 403, { error: 'Choose the folder first' });
    if (!/\.(zip|kinelight)$/i.test(name)) return json(res, 400, { error: 'Only .zip or .kinelight files' });
    const target = join(dir, name);
    try { await pipeline(req, createWriteStream(target)); const st = await fs.stat(target); return json(res, 200, { ok: true, path: target, bytes: st.size }); }
    catch (error) { return json(res, 500, { error: error.message }); }
  }
  if (req.url.startsWith('/reveal?') && req.method === 'POST') {
    if (!isLocal(req)) return json(res, 403, { error: 'Only from this Mac' });
    const p = resolvePath(new URL(req.url, 'http://x').searchParams.get('path') || '');
    if (![...chosenDirs].some((d) => p.startsWith(d + '/'))) return json(res, 403, { error: 'Not a collated file' });
    execFile('open', ['-R', p], () => {});
    return json(res, 200, { ok: true });
  }
  json(res, 404, { error: 'Not found' });
}).listen(PORT, '0.0.0.0', () => console.log(`Kinelight network bridge running on port ${PORT}`));
