/* electron/preload.js — Ponte segura entre a página e o Electron (contextIsolation + sandbox).
   A tela inicial (arquivo local) ganha o controle do servidor; a sala do NerOn (servidor remoto) só recebe
   o nome, o "piscar na barra de tarefas" e o "voltar para a tela inicial". */
const { contextBridge, ipcRenderer } = require('electron');

const isLauncher = location.protocol === 'file:';
let name = '';
try { name = ipcRenderer.sendSync('neron:get-name') || ''; } catch (e) {}

const api = {
  isDesktop: true,
  name,
  flash: () => ipcRenderer.send('neron:flash'),
  backToLauncher: () => ipcRenderer.send('neron:back'),
};

if (!isLauncher) {
  /* áudio só do jogo/app no compartilhamento de tela: o main manda PCM 16 bits estéreo 48 kHz */
  api.appAudio = {
    active: () => ipcRenderer.invoke('neron:app-audio-active'),
    stop: () => ipcRenderer.send('neron:app-audio-stop'),
    onData: (cb) => {
      const fn = (e, chunk) => cb(chunk);
      ipcRenderer.on('neron:app-audio', fn);
      return () => ipcRenderer.removeListener('neron:app-audio', fn);
    },
    onEnd: (cb) => {
      const fn = (e, reason) => cb(reason);
      ipcRenderer.on('neron:app-audio-end', fn);
      return () => ipcRenderer.removeListener('neron:app-audio-end', fn);
    },
  };
}

if (isLauncher) {
  Object.assign(api, {
    getDefaults: () => ipcRenderer.invoke('neron:defaults'),
    startServer: () => ipcRenderer.invoke('neron:server-start'),
    stopServer: () => ipcRenderer.invoke('neron:server-stop'),
    serverStatus: () => ipcRenderer.invoke('neron:server-status'),
    onServerStatus: (cb) => {
      const fn = (e, st) => cb(st);
      ipcRenderer.on('neron:server-status', fn);
      return () => ipcRenderer.removeListener('neron:server-status', fn);
    },
    probe: (url) => ipcRenderer.invoke('neron:probe', url),
    openApp: (url, userName) => ipcRenderer.invoke('neron:open-app', { url, name: userName }),
  });
}

contextBridge.exposeInMainWorld('neronDesktop', api);
