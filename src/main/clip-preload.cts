import type { ClipRequest, MakerBridge } from '../shared/clips.js'
const { contextBridge, ipcRenderer }: typeof import('electron') = require('electron')
const bridge: MakerBridge = {
  on(callback) {
    ipcRenderer.on('clip', (_, request: ClipRequest) => callback(request))
  },
  say(...message) {
    ipcRenderer.send('clip', ...message)
  },
}
contextBridge.exposeInMainWorld('maker', bridge)
