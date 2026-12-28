import type { AloudBridge, MainMessages, Message } from '../shared/ipc.js'
const { contextBridge, ipcRenderer }: typeof import('electron') = require('electron')
const bridge: AloudBridge = {
  on(callback) {
    ipcRenderer.on('aloud', (_, ...message: Message<MainMessages>) => callback(...message))
  },
  say(...message) {
    ipcRenderer.send('aloud', ...message)
  },
}
contextBridge.exposeInMainWorld('aloud', bridge)
