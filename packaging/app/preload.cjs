// Kinelight for Mac: the one thing the page can ask the app for — shows opened from Finder.
const { contextBridge, ipcRenderer, webFrame } = require('electron');

contextBridge.exposeInMainWorld('kinelight', {
  mac: true,
  /** Settings › Appearance › Zoom: the size of everything in the window (1 = 100%). */
  setZoom: (f) => { const n = Number(f); if (n >= 0.5 && n <= 2) webFrame.setZoomFactor(n); },
  getZoom: () => webFrame.getZoomFactor(),
  /** Every display connected to this Mac (for the video output). */
  displays: () => ipcRenderer.invoke('kinelight:displays'),
  /** First-time setup: what macOS allows ({ microphone, camera }), ask for one, or open its page in System Settings. */
  perms: () => ipcRenderer.invoke('kinelight:perms'),
  askPerm: (kind) => ipcRenderer.invoke('kinelight:perm-ask', kind),
  openPerm: (pane) => ipcRenderer.invoke('kinelight:perm-open', pane),
  /** The Bottle Shows menu: called with what was picked ('schedule', 'create', 'standby', 'go', 'complete', 'screen', 'settings', 'lock'). */
  onBottle(cb) {
    ipcRenderer.removeAllListeners('kinelight:bottle');
    ipcRenderer.on('kinelight:bottle', (_e, action) => cb(String(action)));
  },
  /** Called with { name, text } for each .kinelight file opened from Finder, the Dock or File › Open Show. */
  onOpenShow(cb) {
    ipcRenderer.removeAllListeners('kinelight:open-show');
    ipcRenderer.on('kinelight:open-show', (_e, file) => cb(file));
    ipcRenderer.send('kinelight:ready');
  },
});
