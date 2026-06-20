const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('electronAPI', {
  openURL:            (url)        => ipcRenderer.invoke('open-url', url),
  searchJobs:         (params)     => ipcRenderer.invoke('search-jobs', params),
  openPlatform:       (id)         => ipcRenderer.invoke('open-platform', id),
  checkPlatformAuth:  ()           => ipcRenderer.invoke('check-platform-auth'),
  disconnectPlatform: (id)         => ipcRenderer.invoke('disconnect-platform', id)
})
