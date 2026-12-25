const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('kasirDesktop', {
  loadData: () => ipcRenderer.invoke('data:load'),
  saveData: (data) => ipcRenderer.invoke('data:save', data),
  exportCsv: (payload) => ipcRenderer.invoke('file:export-csv', payload),
})
