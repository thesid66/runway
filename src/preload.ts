import { contextBridge, ipcRenderer } from 'electron';
import type { RunwayAPI } from './shared';
const api: RunwayAPI = {
  snapshot: () => ipcRenderer.invoke('runway:snapshot'),
  addLocation: () => ipcRenderer.invoke('runway:addLocation'),
  removeLocation: location => ipcRenderer.invoke('runway:removeLocation', location),
  rescan: () => ipcRenderer.invoke('runway:rescan'),
  favourite: id => ipcRenderer.invoke('runway:favourite', id),
  chooseScript: (id, script) => ipcRenderer.invoke('runway:chooseScript', id, script),
  start: (id, script) => ipcRenderer.invoke('runway:start', id, script),
  stop: id => ipcRenderer.invoke('runway:stop', id),
  restart: id => ipcRenderer.invoke('runway:restart', id),
  clear: id => ipcRenderer.invoke('runway:clear', id),
  openFolder: id => ipcRenderer.invoke('runway:openFolder', id),
  openUrl: id => ipcRenderer.invoke('runway:openUrl', id),
  resetSettings: () => ipcRenderer.invoke('runway:resetSettings'),
  subscribe: callback => { const handler = () => callback(); ipcRenderer.on('runway:changed', handler); return () => ipcRenderer.removeListener('runway:changed', handler); }
};
contextBridge.exposeInMainWorld('runway', api);
