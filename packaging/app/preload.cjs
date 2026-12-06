// Kinelight for Mac: the one thing the page can ask the app for — shows opened from Finder.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kinelight', {
  mac: true,
  /** Every display connected to this Mac (for the video output). */
  displays: () => ipcRenderer.invoke('kinelight:displays'),
  /** First-time setup: what macOS allows ({ microphone, camera }), ask for one, or open its page in System Settings. */
  perms: () => ipcRenderer.invoke('kinelight:perms'),
  askPerm: (kind) => ipcRenderer.invoke('kinelight:perm-ask', kind),
  openPerm: (pane) => ipcRenderer.invoke('kinelight:perm-open', pane),
  /** Called with { name, text } for each .kinelight file opened from Finder, the Dock or File › Open Show. */
  onOpenShow(cb) {
    ipcRenderer.removeAllListeners('kinelight:open-show');
    ipcRenderer.on('kinelight:open-show', (_e, file) => cb(file));
    ipcRenderer.send('kinelight:ready');
  },
});
