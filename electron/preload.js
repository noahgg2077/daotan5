import { contextBridge, ipcRenderer } from 'electron';

const repo = (name, methods) =>
  Object.fromEntries(methods.map((m) => [m, (...args) => ipcRenderer.invoke(`${name}:${m}`, ...args)]));

contextBridge.exposeInMainWorld('api', {
  persons:   repo('persons',   ['list', 'get', 'create', 'update', 'remove']),
  families:  repo('families',  ['list', 'create', 'update', 'remove']),
  templates: repo('templates', ['list', 'get', 'create', 'update', 'remove']),
  fonts:     repo('fonts',     ['list', 'get', 'create', 'remove']),
  printers:  repo('printers',  ['list', 'get', 'upsert']),
  print: {
    list: () => ipcRenderer.invoke('print:list'),
    send: (bytes, opts) => ipcRenderer.invoke('print:send', bytes, opts),
  },
  backupTo:  () => ipcRenderer.invoke('app:backupTo'),
  exportPdf: (bytes, name) => ipcRenderer.invoke('app:exportPdf', bytes, name),
});
