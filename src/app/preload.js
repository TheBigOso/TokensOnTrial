'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const call = name => async (...args) => {
  const r = await ipcRenderer.invoke(name, ...args);
  if (r.error) throw new Error(r.error);
  return r.ok;
};
contextBridge.exposeInMainWorld('tot', Object.fromEntries(['load', 'project', 'preview', 'apply', 'history', 'undo', 'openCopies', 'chooseFolder'].map(n => [n, call(n)])));
