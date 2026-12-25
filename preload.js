'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('vp', {
  state: () => ipcRenderer.invoke('state'),
  engine: () => ipcRenderer.invoke('engine'),
  pickFolders: (opts) => ipcRenderer.invoke('folders:pick', opts),
  addFolders: (paths) => ipcRenderer.invoke('folders:add', paths),
  removeFolder: (id) => ipcRenderer.invoke('folders:remove', id),
  restoreFolder: (f) => ipcRenderer.invoke('folders:restore', f),
  refreshDrive: () => ipcRenderer.invoke('folders:refreshDrive'),
  scan: (id) => ipcRenderer.invoke('folder:scan', id),
  createAlbum: (name, files) => ipcRenderer.invoke('albums:create', name, files),
  updateAlbum: (id, patch) => ipcRenderer.invoke('albums:update', id, patch),
  deleteAlbum: (id) => ipcRenderer.invoke('albums:delete', id),
  setPrefs: (patch) => ipcRenderer.invoke('prefs:set', patch),
  setResume: (file, t, d) => ipcRenderer.invoke('resume:set', file, t, d),
  probe: (file) => ipcRenderer.invoke('video:probe', file),
  subs: (file) => ipcRenderer.invoke('video:subs', file),
  subtitle: (file, which) => ipcRenderer.invoke('video:subtitle', file, which),
  pickSubtitle: () => ipcRenderer.invoke('video:pickSubtitle'),
  snapshot: (file, t) => ipcRenderer.invoke('video:snapshot', file, t),
  showInFolder: (file) => ipcRenderer.invoke('video:show', file),
  playing: (on) => ipcRenderer.invoke('power:playing', on),
  trash: (files) => ipcRenderer.invoke('files:trash', files),
  copyFiles: (files) => ipcRenderer.invoke('files:copy', files),
  copyTo: (files) => ipcRenderer.invoke('files:copyTo', files),
  convert: (files, opts) => ipcRenderer.invoke('files:convert', files, opts),
  cancelConvert: () => ipcRenderer.invoke('files:convertCancel'),
  merge: (files, opts) => ipcRenderer.invoke('files:merge', files, opts),
  pickDir: (title) => ipcRenderer.invoke('files:pickDir', title),
  cacheSize: () => ipcRenderer.invoke('cache:size'),
  clearCache: () => ipcRenderer.invoke('cache:clear'),
  downloadDrive: () => ipcRenderer.invoke('drive:download'),
  // Đường dẫn thật của file / thư mục được kéo thả vào cửa sổ.
  pathOf: (file) => webUtils.getPathForFile(file),
  on: (channel, cb) => {
    if (!['folder:changed', 'menu:add', 'convert:progress', 'open:file'].includes(channel)) return;
    ipcRenderer.on(channel, (_, ...args) => cb(...args));
  },
});
