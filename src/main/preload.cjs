const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('aloud', { on: f => ipcRenderer.on('aloud', (_, type, data) => f(type, data)), say: (type, data) => ipcRenderer.send('aloud', type, data) })
