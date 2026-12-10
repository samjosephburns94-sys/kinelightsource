// Kinelight for Mac: runs the Lumen DMX bridge and serves the show-control UI in its own window.
const { app, BrowserWindow, Menu, shell, session, dialog, ipcMain, screen, systemPreferences } = require('electron');
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

// The UI always runs at this address. The window keeps the show for this address, so it must not change.
const UI_PORT = 3101;
const ORIGIN = `http://127.0.0.1:${UI_PORT}`;
const WEB = path.join(__dirname, 'web');
const BRIDGE = path.join(__dirname, 'server', 'local-bridge.mjs');

const data = app.getPath('userData'); // ~/Library/Application Support/Kinelight
const backups = path.join(data, 'Backups');
const library = path.join(data, 'fixture-index.json');

let bridge = null;
let bridgeLog = [];
let mainWindow = null;

// .kinelight files opened from Finder (double-click, Open With, or dropped on the Dock icon). They can arrive before
// the window exists, so they wait until the page says it's listening.
const pendingShows = [];
let showListener = null;
function openShowFile(file) {
  if (!/\.(kinelight|json)$/i.test(file)) return;
  pendingShows.push(file);
  if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); }
  flushShows();
}
function flushShows() {
  if (!showListener || showListener.isDestroyed()) return;
  while (pendingShows.length) {
    const file = pendingShows.shift();
    fs.readFile(file, 'utf8', (err, text) => {
      if (err) return dialog.showErrorBox('Kinelight', `Couldn\u2019t open ${path.basename(file)}.\n\n${err.message}`);
      showListener.send('kinelight:open-show', { name: path.basename(file), text });
    });
  }
}
app.on('open-file', (e, file) => { e.preventDefault(); openShowFile(file); });
// Every display, for the video output picker.
// First-time setup: what macOS has allowed, asking for the microphone and camera, and opening the right page of
// System Settings › Privacy & Security for the ones only the user can switch on there.
const mediaStatus = (kind) => { try { return systemPreferences.getMediaAccessStatus(kind); } catch { return 'unknown'; } };
ipcMain.handle('kinelight:perms', () => ({ microphone: mediaStatus('microphone'), camera: mediaStatus('camera') }));
ipcMain.handle('kinelight:perm-ask', async (_e, kind) => { if (kind !== 'microphone' && kind !== 'camera') return false; try { return await systemPreferences.askForMediaAccess(kind); } catch { return false; } });
ipcMain.handle('kinelight:perm-open', async (_e, pane) => {
  if (!['LocalNetwork', 'Microphone', 'Camera', 'Automation', 'FilesAndFolders'].includes(pane)) return;
  await shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?Privacy_${pane}`);
});
ipcMain.handle('kinelight:displays', () => {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, i) => ({ id: String(d.id), label: d.label || `Display ${i + 1}`, x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height, primary: d.id === primary }));
});
ipcMain.on('kinelight:ready', (e) => { if (mainWindow && e.sender === mainWindow.webContents) { showListener = e.sender; flushShows(); } });

if (!app.requestSingleInstanceLock()) { app.quit(); }
app.on('second-instance', (_e, argv) => { argv.slice(1).filter((a) => /\.kinelight$/i.test(a)).forEach(openShowFile); if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); } });

function prepareData() {
  fs.mkdirSync(backups, { recursive: true });
  // The fixture library can be rebuilt from inside the app, so keep a writable copy.
  if (!fs.existsSync(library)) fs.copyFileSync(path.join(WEB, 'fixture-index.json'), library);
}

function portInUse(port) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/', timeout: 800 }, (res) => { res.resume(); resolve(true); });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

async function startBridge() {
  // If a bridge is already running (e.g. Lumen started from the showcontrol folder), use that one.
  if (await portInUse(8787)) { console.log('Bridge already running on 8787 — using it.'); return; }
  bridge = spawn(process.execPath, [BRIDGE], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', LUMEN_BACKUP_DIR: backups, LUMEN_LIBRARY_FILE: library },
    cwd: data,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const keep = (d) => { bridgeLog.push(String(d)); if (bridgeLog.length > 200) bridgeLog.shift(); };
  bridge.stdout.on('data', keep);
  bridge.stderr.on('data', keep);
  bridge.on('exit', (code) => {
    const crashed = bridge && !app.isQuitting;
    bridge = null;
    if (crashed && code !== 0) {
      fs.writeFileSync(path.join(data, 'bridge-error.log'), bridgeLog.join(''));
      console.error('Bridge stopped', code);
    }
  });
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.ttf': 'font/ttf', '.wasm': 'application/wasm', '.rsc': 'text/x-component', '.txt': 'text/plain',
  '.task': 'application/octet-stream', '.tflite': 'application/octet-stream', '.onnx': 'application/octet-stream',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.mp4': 'video/mp4',
};

function startWebServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      let url = decodeURIComponent((req.url || '/').split('?')[0]);
      if (url === '/fixture-index.json' && fs.existsSync(library)) return send(res, library);
      let file = path.normalize(path.join(WEB, url));
      if (!file.startsWith(WEB)) { res.writeHead(403); return res.end(); }
      try {
        if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
      } catch {
        // Unknown paths (e.g. /?screen=stage handled by the app) get the app itself.
        file = path.extname(file) ? null : path.join(WEB, 'index.html');
      }
      if (!file || !fs.existsSync(file)) { res.writeHead(404); return res.end('Not found'); }
      send(res, file);
    });
    server.on('error', reject);
    server.listen(UI_PORT, '127.0.0.1', () => resolve(server));
  });
}

function send(res, file) {
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1000, minHeight: 640,
    title: 'Kinelight', backgroundColor: '#0b0d10', show: false,
    webPreferences: { contextIsolation: true, sandbox: true, backgroundThrottling: false, preload: path.join(__dirname, 'preload.cjs') },
  });
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.webContents.setWindowOpenHandler(({ url, frameName, features }) => {
    // The video output: borderless and black, on the display it was opened for (full screen on any other display).
    if (frameName === 'kinelight-video') {
      const f = Object.fromEntries(String(features || '').split(',').map((p) => p.trim().split('=')));
      const x = Number(f.left) || 0, y = Number(f.top) || 0, width = Number(f.width) || 960, height = Number(f.height) || 540;
      return { action: 'allow', overrideBrowserWindowOptions: { x, y, width, height, frame: false, fullscreen: f.fullscreen === 'yes', backgroundColor: '#000000', autoHideMenuBar: true, title: 'Kinelight — video output', webPreferences: { backgroundThrottling: false } } };
    }
    // The bottle screen: black, for the video output (double-click it for full screen).
    if (frameName === 'kinelight-bottle-screen') {
      return { action: 'allow', overrideBrowserWindowOptions: { backgroundColor: '#000000', autoHideMenuBar: true, title: 'Kinelight — bottle screen', webPreferences: { backgroundThrottling: false } } };
    }
    // Pop-out screens (stage view, cue list, video) stay in the app; anything else opens in the browser.
    if (url === '' || url === 'about:blank' || url.startsWith(ORIGIN)) {
      return { action: 'allow', overrideBrowserWindowOptions: { backgroundColor: '#0b0d10', autoHideMenuBar: true } };
    }
    shell.openExternal(url); return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(ORIGIN)) { e.preventDefault(); shell.openExternal(url); } });
  mainWindow.webContents.on('did-start-navigation', (_e, _url, inPlace, isMain) => { if (isMain && !inPlace) showListener = null; });
  mainWindow.on('closed', () => { mainWindow = null; showListener = null; });
  mainWindow.loadURL(ORIGIN + '/');
}

/** A Bottle Shows menu item: the page does the work (it knows the schedule). */
function bottle(action) { if (mainWindow) { mainWindow.show(); mainWindow.webContents.send('kinelight:bottle', action); } }

function buildMenu() {
  const template = [
    { role: 'appMenu' },
    { label: 'File', submenu: [
      { label: 'Open Show…', accelerator: 'CmdOrCtrl+O', click: async () => {
        const r = await dialog.showOpenDialog(mainWindow, { title: 'Open show', properties: ['openFile'], filters: [{ name: 'Kinelight show', extensions: ['kinelight', 'json'] }] });
        if (!r.canceled && r.filePaths[0]) openShowFile(r.filePaths[0]);
      } },
      { type: 'separator' },
      { label: 'Open Backups Folder', click: () => shell.openPath(backups) },
      { type: 'separator' }, { role: 'close' },
    ] },
    { role: 'editMenu' },
    { label: 'View', submenu: [
      { role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' },
      { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' },
    ] },
    // Bottle shows: the schedule and the show that's on, from the menu bar.
    { label: 'Bottle Shows', submenu: [
      { label: 'Schedule', accelerator: 'CmdOrCtrl+Alt+1', click: () => bottle('schedule') },
      { label: 'Create Custom Show…', accelerator: 'CmdOrCtrl+Alt+N', click: () => bottle('create') },
      { type: 'separator' },
      { label: 'Standby Next Show', accelerator: 'CmdOrCtrl+Alt+S', click: () => bottle('standby') },
      { label: 'GO Next Show', accelerator: 'CmdOrCtrl+Alt+G', click: () => bottle('go') },
      { label: 'Mark Show Complete', accelerator: 'CmdOrCtrl+Alt+K', click: () => bottle('complete') },
      { type: 'separator' },
      { label: 'Open Bottle Screen', click: () => bottle('screen') },
      { label: 'Settings: Change Password…', click: () => bottle('settings') },
      { label: 'Lock Bottle Shows', click: () => bottle('lock') },
    ] },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(async () => {
  prepareData();
  // Camera (tracking), microphone (audio), MIDI controllers and full screen are all used by the app.
  const allowed = new Set(['media', 'midi', 'midiSysex', 'fullscreen', 'clipboard-read', 'clipboard-sanitized-write', 'notifications', 'window-management']);
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(allowed.has(permission)));
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => allowed.has(permission) || permission === 'hid');
  // USB HID for the Elgato Stream Deck + (0fd9:0084): pick it automatically, and allow it.
  session.defaultSession.on('select-hid-device', (event, details, callback) => {
    event.preventDefault();
    const d = details.deviceList.find((x) => x.vendorId === 0x0fd9 && x.productId === 0x0084) || details.deviceList.find((x) => /stream ?deck/i.test(x.name || '')) || details.deviceList[0];
    callback(d ? d.deviceId : '');
  });
  session.defaultSession.setDevicePermissionHandler((d) => d.deviceType === 'hid');
  // Saving a show asks where to put it, and it's always a .kinelight file.
  session.defaultSession.on('will-download', (_e, item) => {
    const name = item.getFilename();
    if (/\.kinelight$/i.test(name)) item.setSaveDialogOptions({ title: 'Save show', buttonLabel: 'Save', defaultPath: path.join(app.getPath('documents'), name), filters: [{ name: 'Kinelight show', extensions: ['kinelight'] }] });
  });
  buildMenu();
  await startBridge();
  try { await startWebServer(); }
  catch (e) {
    dialog.showErrorBox('Kinelight can’t start', `Port ${UI_PORT} is already in use. Quit the other copy of Kinelight and try again.\n\n${e.message}`);
    app.quit(); return;
  }
  createWindow();
  app.on('activate', () => { if (!mainWindow) createWindow(); });
});

app.on('before-quit', () => { app.isQuitting = true; if (bridge) bridge.kill(); });
app.on('window-all-closed', () => app.quit());
