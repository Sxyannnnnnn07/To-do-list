const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('widgetAPI', {
  getState: () => ipcRenderer.invoke('widget:get-state'),
  getBounds: () => ipcRenderer.invoke('widget:get-bounds'),
  setBounds: (bounds) => ipcRenderer.send('widget:set-bounds', bounds),
  saveBounds: () => ipcRenderer.invoke('widget:save-bounds'),
  setAlwaysOnTop: (enabled) => ipcRenderer.invoke('widget:set-always-on-top', enabled),
  setTheme: (theme) => ipcRenderer.invoke('widget:set-theme', theme),
  setAutoStart: (enabled) => ipcRenderer.invoke('widget:set-auto-start', enabled),
  hide: () => ipcRenderer.invoke('widget:hide'),
  hideWidget: (id) => ipcRenderer.invoke('widget:hide-widget', id),
  openWeb: () => ipcRenderer.invoke('widget:open-web'),
  openExternal: (url) => ipcRenderer.invoke('widget:open-external', url),
  startBrowserAuth: () => ipcRenderer.invoke('widget:start-browser-auth'),
  getMediaState: () => ipcRenderer.invoke('media:get-state'),
  mediaCommand: (cmd) => ipcRenderer.invoke('media:command', cmd),
  seekMedia: (seconds) => ipcRenderer.invoke('media:seek', seconds),
  openSpotify: () => ipcRenderer.invoke('media:open-spotify'),
  onTriggerSync: (cb) => ipcRenderer.on('widget:trigger-sync', () => cb()),
  onStateUpdated: (cb) => ipcRenderer.on('widget:state-updated', (_e, state) => cb(state)),
  onAuthReceived: (cb) => ipcRenderer.on('widget:auth-received', (_e, data) => cb(data)),
  onMediaUpdate: (cb) => ipcRenderer.on('media:update', (_e, data) => cb(data))
});
