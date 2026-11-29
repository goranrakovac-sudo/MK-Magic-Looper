const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  exportFiles: o => ipcRenderer.invoke('export', o)
});
