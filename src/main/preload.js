'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  // ── HTTP ──────────────────────────────────────────────
  httpRequest:  (opts) => ipcRenderer.invoke('http-request', opts),

  // ── WebSocket ─────────────────────────────────────────
  wsConnect:    (opts) => ipcRenderer.invoke('ws-connect',    opts),
  wsSend:       (opts) => ipcRenderer.invoke('ws-send',       opts),
  wsDisconnect: (opts) => ipcRenderer.invoke('ws-disconnect', opts),
  wsPing:       (opts) => ipcRenderer.invoke('ws-ping',       opts),

  onWsEvent: (cb) => {
    ipcRenderer.removeAllListeners('ws-event');
    ipcRenderer.on('ws-event', (_, data) => cb(data));
  },

  // ── Backend Log Stream ────────────────────────────────
  //  Every log from main.js is forwarded here in real-time
  onBackendLog: (cb) => {
    ipcRenderer.removeAllListeners('backend-log');
    ipcRenderer.on('backend-log', (_, entry) => cb(entry));
  },

  // ── Persistent Storage ────────────────────────────────
  storeGet: (key)        => ipcRenderer.invoke('store-get', key),
  storeSet: (key, value) => ipcRenderer.invoke('store-set', key, value),

  // ── File dialogs ──────────────────────────────────────
  exportFile:   (opts) => ipcRenderer.invoke('export-file',    opts),
  openExternal: (url)  => ipcRenderer.invoke('open-external',  url),
  getVersion:   ()     => ipcRenderer.invoke('get-version'),

  // ── Menu events ───────────────────────────────────────
  onMenuEvent: (cb) => {
    const events = [
      'menu-new-tab', 'menu-close-tab',
      'menu-save',    'menu-export',
      'import-collection'
    ];
    events.forEach(ev => {
      ipcRenderer.removeAllListeners(ev);
      ipcRenderer.on(ev, (_, data) => cb(ev, data));
    });
  }
});
