/* electron/picker-preload.js — Ponte do seletor de tela (picker.html). */
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('picker', {
  data: () => ipcRenderer.invoke('picker:data'),
  choose: (id, audio, audioSource) => ipcRenderer.send('picker:choose', { id, audio, audioSource }),
  cancel: () => ipcRenderer.send('picker:choose', null),
});
