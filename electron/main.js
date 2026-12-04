/* electron/main.js — Processo principal do NerOn desktop.
   - Tela inicial (launcher) com Modo Host (liga o server.js aqui dentro) e Modo Cliente (conecta no link do túnel)
   - Bandeja do sistema (fechar = minimizar para a bandeja sem derrubar a call)
   - Permissões automáticas de microfone e compartilhamento de tela nativo (desktopCapturer + seletor próprio) */

const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const {
  app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, session, desktopCapturer, shell, net, dialog,
} = require('electron');
const config = require('./config');

/* ---------- caminhos (funcionam no `npm start` e dentro do .exe/asar) ---------- */
const ROOT = path.join(__dirname, '..');
const asset = (f) => path.join(__dirname, 'assets', f);
const LAUNCHER = path.join(__dirname, 'launcher.html');
const PICKER = path.join(__dirname, 'picker.html');

/* public/ é desempacotado do asar (asarUnpack no package.json): o Express lê arquivos reais do disco */
function publicDir() {
  const list = app.isPackaged
    ? [path.join(process.resourcesPath, 'app.asar.unpacked', 'public'), path.join(process.resourcesPath, 'app', 'public'), path.join(ROOT, 'public')]
    : [path.join(ROOT, 'public')];
  return list.find((p) => fs.existsSync(path.join(p, 'index.html'))) || list[list.length - 1];
}

/* ---------- estado ---------- */
let win = null, tray = null, picker = null;
let quitting = false, trayHintShown = false;
let srv = null;                            // { port, close } quando o servidor está ligado
let serverState = { status: 'off', port: config.PORT, error: null };
let appOrigin = null;                      // origem do servidor aberto (ex.: https://xyz.trycloudflare.com)
let appUrl = null;
let userName = '';

/* nome do usuário guardado entre aberturas (a tela do app lê via preload) */
const prefsFile = () => path.join(app.getPath('userData'), 'neron-desktop.json');
function loadPrefs() { try { return JSON.parse(fs.readFileSync(prefsFile(), 'utf8')); } catch (e) { return {}; } }
function savePrefs(patch) { try { fs.writeFileSync(prefsFile(), JSON.stringify({ ...loadPrefs(), ...patch }, null, 2)); } catch (e) {} }

/* ---------- instância única: abrir o .exe de novo só traz a janela para a frente ---------- */
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else app.on('second-instance', () => showWindow());

/* áudio de entrada/saída e retomada automática da call sem precisar de clique */
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
if (process.platform === 'win32') app.setAppUserModelId('com.neron.desktop');

/* ---------- servidor embutido (Modo Host) ---------- */
function setServerState(patch) {
  serverState = { ...serverState, ...patch };
  win?.webContents.send('neron:server-status', serverState);
  buildTrayMenu();
}

async function startHost() {
  if (srv) return { ok: true, port: srv.port };
  setServerState({ status: 'starting', error: null });
  try {
    const { startServer } = require(path.join(ROOT, 'server.js'));
    srv = await startServer({ port: config.PORT, publicDir: publicDir(), accessCode: config.ACCESS_CODE });
    setServerState({ status: 'on', port: srv.port, error: null });
    return { ok: true, port: srv.port };
  } catch (e) {
    srv = null;
    let message = 'Não foi possível ligar o servidor: ' + (e.message || e);
    let neronRunning = false;
    if (e.code === 'EADDRINUSE') {
      neronRunning = (await probe('http://localhost:' + config.PORT)).ok;
      message = neronRunning
        ? 'A porta ' + config.PORT + ' já está em uso por outro servidor NerOn (ex.: um "npm run server" aberto). Você pode entrar nele ou fechá-lo e tentar de novo.'
        : 'A porta ' + config.PORT + ' já está em uso por outro programa. Feche o programa que está usando essa porta e tente de novo.';
    } else if (e.code === 'EACCES') {
      message = 'O Windows não deixou usar a porta ' + config.PORT + ' (permissão negada).';
    }
    setServerState({ status: 'error', error: message });
    return { ok: false, code: e.code || 'ERR', message, neronRunning };
  }
}

async function stopHost() {
  if (!srv) { setServerState({ status: 'off', error: null }); return { ok: true }; }
  const s = srv; srv = null;
  setServerState({ status: 'stopping' });
  try { await s.close(); } catch (e) {}
  setServerState({ status: 'off', error: null });
  /* se a janela estava na sala do próprio servidor, volta para a tela inicial */
  if (appOrigin && isLocal(appOrigin)) showLauncher({ stay: true });
  return { ok: true };
}

/* ---------- "o servidor está no ar?" (feito aqui no main: sem CORS e passando pelo proxy do sistema) ---------- */
function normalizeUrl(raw) {
  let s = String(raw || '').trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = (/^(localhost|127\.|\d+\.\d+\.\d+\.\d+)(:|\/|$)/i.test(s) ? 'http://' : 'https://') + s;
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.origin;                     // ignora caminho/barra final: o NerOn sempre está na raiz
  } catch (e) { return null; }
}
const isLocal = (origin) => /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);

async function probe(raw) {
  const origin = normalizeUrl(raw);
  if (!origin) return { ok: false, reason: 'url' };
  try {
    const r = await net.fetch(origin + '/health', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    if (!r.ok) return { ok: false, reason: 'http', status: r.status };   // ex.: 502/530 do Cloudflare = túnel no ar, PC do host desligado
    const j = await r.json().catch(() => null);
    return j && j.app === 'neron' ? { ok: true, origin } : { ok: false, reason: 'not-neron' };
  } catch (e) {
    return { ok: false, reason: 'offline' };
  }
}

/* ---------- janela ---------- */
function createWindow() {
  win = new BrowserWindow({
    width: 1360, height: 840, minWidth: 940, minHeight: 600,
    backgroundColor: '#090909',
    title: 'NerOn',
    icon: asset('icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,         // minimizado/na bandeja o áudio e o WebRTC continuam rodando liso
      spellcheck: false,
    },
  });
  Menu.setApplicationMenu(null);
  win.once('ready-to-show', () => win.show());

  win.on('close', (e) => {
    if (quitting || !config.CLOSE_TO_TRAY) return;
    e.preventDefault();
    win.hide();
    if (!trayHintShown && tray && process.platform === 'win32') {
      trayHintShown = true;
      try { tray.displayBalloon({ iconType: 'info', title: 'NerOn continua rodando', content: 'A call e o servidor seguem ligados. Para sair de verdade, use o menu da bandeja.' }); } catch (er) {}
    }
  });

  /* atalhos (o menu fica escondido) */
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    const k = input.key.toLowerCase();
    if (k === 'f5' || (input.control && k === 'r')) { e.preventDefault(); win.webContents.reload(); }
    else if (k === 'f12' || (input.control && input.shift && k === 'i')) { e.preventDefault(); win.webContents.toggleDevTools(); }
    else if (k === 'f11') { e.preventDefault(); win.setFullScreen(!win.isFullScreen()); }
  });

  /* links externos abrem no navegador; nada de janelas novas dentro do app */
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith('file:')) return;
    try { if (appOrigin && new URL(url).origin === appOrigin) return; } catch (er) {}
    e.preventDefault();
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
  });

  win.webContents.on('did-start-navigation', (d) => { if (d.isMainFrame && !d.isSameDocument) stopAppAudio(); });

  /* o servidor caiu/está desligado enquanto a sala carregava → volta para a tela de espera, que entra sozinha depois */
  win.webContents.on('did-fail-load', (e, code, desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3 || !appUrl || url.startsWith('file:')) return;   // -3 = navegação cancelada
    showLauncher({ wait: appUrl });
  });
  win.webContents.on('did-navigate', (e, url, httpCode) => {
    if (appUrl && !url.startsWith('file:') && httpCode >= 500) showLauncher({ wait: appUrl });   // página de erro do Cloudflare (502/530)
  });
  win.webContents.on('render-process-gone', () => { if (!quitting) showLauncher(appUrl ? { wait: appUrl } : {}); });

  showLauncher({ boot: true });
}

function showLauncher(q = {}) {
  if (!win) return;
  stopAppAudio();
  appOrigin = null;
  const query = {};
  if (q.wait) query.wait = q.wait;
  if (q.stay) query.stay = '1';
  if (q.boot) query.boot = '1';
  win.loadFile(LAUNCHER, { query });
  win.setTitle('NerOn');
}

function openApp(raw) {
  const origin = normalizeUrl(raw);
  if (!origin || !win) return { ok: false };
  stopAppAudio();
  appOrigin = origin;
  appUrl = origin;
  win.loadURL(origin + '/');
  return { ok: true, origin };
}

function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

/* ---------- bandeja do sistema ---------- */
function buildTrayMenu() {
  if (!tray) return;
  const st = serverState.status;
  const label = st === 'on' ? 'Servidor: Online (porta ' + serverState.port + ')'
    : st === 'starting' ? 'Servidor: ligando…' : st === 'error' ? 'Servidor: erro (veja a tela inicial)' : 'Servidor: desligado';
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Abrir NerOn', click: showWindow },
    { type: 'separator' },
    { label, enabled: false },
    st === 'on'
      ? { label: 'Desligar servidor', click: () => stopHost() }
      : { label: 'Ligar servidor neste PC', enabled: st !== 'starting', click: async () => { const r = await startHost(); if (r.ok) { openApp('http://localhost:' + r.port); } showWindow(); } },
    { label: 'Trocar servidor (tela inicial)', click: () => { showLauncher({ stay: true }); showWindow(); } },
    { type: 'separator' },
    { label: 'Sair do NerOn', click: () => { quitting = true; app.quit(); } },
  ]));
  tray.setToolTip('NerOn — ' + label);
}

function createTray() {
  let img = nativeImage.createFromPath(asset('tray.png'));
  if (img.isEmpty()) img = nativeImage.createFromPath(asset('icon.png')).resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.on('click', showWindow);
  tray.on('double-click', showWindow);
  buildTrayMenu();
}

/* ---------- áudio só do jogo/app (Windows 10 2004+ / 11) ----------
   O 'loopback' do Windows pega o som do PC INTEIRO — inclusive o Discord e a própria call — e quem está
   ouvindo escuta a própria voz de volta. Aqui capturamos só o processo da janela escolhida (e os filhos dele),
   via API de captura por processo do Windows (pacote application-loopback: PCM 16 bits, estéreo, 48 kHz). */
let appCap = null;                         // { proc, pid }

function loopbackBin(name) {
  if (process.platform !== 'win32') return null;
  try {
    let dir = path.join(path.dirname(require.resolve('application-loopback/package.json')), 'bin', 'win32-x64');
    dir = dir.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);   // .exe não roda de dentro do asar
    const p = path.join(dir, name);
    return fs.existsSync(p) ? p : null;
  } catch (e) { return null; }
}

/* hwnd da janela (vem do id "window:HWND:0" do desktopCapturer) → id do processo */
function pidOfWindow(hwnd) {
  return new Promise((resolve) => {
    const exe = loopbackBin('ProcessList.exe');
    if (!exe) return resolve(null);
    let out = '';
    let p;
    try { p = spawn(exe, [], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }); } catch (e) { return resolve(null); }
    const t = setTimeout(() => { try { p.kill(); } catch (e) {} resolve(null); }, 4000);
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (d) => (out += d));
    p.on('error', () => { clearTimeout(t); resolve(null); });
    p.on('close', () => {
      clearTimeout(t);
      const line = out.split('\n').map((l) => l.replace('\r', '').split(';')).find((c) => c[1] === String(hwnd));
      resolve(line ? line[0] : null);
    });
  });
}

function appAudioEnded(reason) {
  if (win && !win.isDestroyed()) win.webContents.send('neron:app-audio-end', reason);
}

async function startAppAudio(hwnd) {
  stopAppAudio();
  const exe = loopbackBin('ApplicationLoopback.exe');
  if (!exe) return false;
  const pid = await pidOfWindow(hwnd);
  if (!pid || pid === String(process.pid)) return false;
  let proc;
  try { proc = spawn(exe, [pid], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }); } catch (e) { return false; }
  const cap = { proc, pid, started: Date.now() };
  appCap = cap;
  let first = true;
  proc.stdout.on('data', (buf) => {
    if (appCap !== cap) return;
    if (first) {
      first = false;
      /* se o Windows não suportar, o programa escreve "Failed to start capture…" em vez de áudio */
      if (buf.slice(0, 64).toString('latin1').replace(/\0/g, '').startsWith('Failed')) { stopAppAudio(); appAudioEnded('unsupported'); return; }
    }
    if (win && !win.isDestroyed()) win.webContents.send('neron:app-audio', buf);
  });
  proc.on('error', () => { if (appCap === cap) { appCap = null; appAudioEnded('unsupported'); } });
  proc.on('exit', () => {
    if (appCap !== cap) return;
    appCap = null;
    appAudioEnded(Date.now() - cap.started < 3000 ? 'unsupported' : 'ended');   // fechou o jogo, por exemplo
  });
  return true;
}

function stopAppAudio() {
  const cap = appCap;
  if (!cap) return;
  appCap = null;
  try { cap.proc.stdin.end(); } catch (e) {}
  try { cap.proc.kill(); } catch (e) {}
}

/* ---------- permissões: microfone/câmera e captura de tela liberados sem perguntar ---------- */
const ALLOWED = new Set(['media', 'display-capture', 'fullscreen', 'notifications', 'clipboard-read', 'clipboard-sanitized-write', 'speaker-selection']);
function trusted(urlOrOrigin) {
  if (!urlOrOrigin) return false;
  if (urlOrOrigin.startsWith('file:')) return true;
  try { const o = new URL(urlOrOrigin).origin; return o === appOrigin || isLocal(o); } catch (e) { return false; }
}

function setupSession() {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((wc, permission, cb, details) => {
    cb(ALLOWED.has(permission) && trusted(details?.requestingUrl || wc?.getURL()));
  });
  ses.setPermissionCheckHandler((wc, permission, origin) => ALLOWED.has(permission) && trusted(origin || wc?.getURL()));

  /* getDisplayMedia() → seletor de tela/janela do próprio NerOn (o Electron não tem um no Windows) */
  ses.setDisplayMediaRequestHandler(async (request, callback) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; callback(v); } };
    try {
      if (!trusted(request.securityOrigin)) return finish(null);
      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 }, fetchWindowIcons: true });
      const own = win?.getMediaSourceId?.();
      const list = sources.filter((s) => s.id !== own);       // esconde a própria janela do NerOn (evita o efeito "espelho infinito")
      if (!list.length) return finish(null);
      const choice = await openPicker(list, !!request.audioRequested);
      if (!choice) return finish(null);
      const src = list.find((s) => s.id === choice.id);
      if (!src) return finish(null);
      const streams = { video: src };
      stopAppAudio();
      if (request.audioRequested && process.platform === 'win32') {
        if (choice.audio === 'system') streams.audio = 'loopback';            // som do PC inteiro (pode dar eco)
        else if (choice.audio === 'app' && choice.audioSource) {               // só o som do jogo/app escolhido
          const hwnd = String(choice.audioSource).split(':')[1];
          if (!(await startAppAudio(hwnd))) appAudioEnded('unsupported');
        }
      }
      finish(streams);
    } catch (e) {
      console.error('[neron] captura de tela:', e);
      finish(null);
    }
  });
}

/* seletor de tela: janelinha modal com miniaturas */
function openPicker(sources, audioRequested) {
  return new Promise((resolve) => {
    if (picker) { try { picker.close(); } catch (e) {} }
    const prefs = loadPrefs();
    picker = new BrowserWindow({
      parent: win, modal: true, width: 760, height: 560, minWidth: 520, minHeight: 400,
      title: 'Compartilhar tela — NerOn', backgroundColor: '#090909', icon: asset('icon.png'),
      autoHideMenuBar: true, show: false, resizable: true, minimizable: false, maximizable: false,
      webPreferences: { preload: path.join(__dirname, 'picker-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    picker.setMenu(null);
    const payload = {
      audioRequested: audioRequested && process.platform === 'win32',
      appAudio: !!loopbackBin('ApplicationLoopback.exe'),
      audioScreen: prefs.audioScreen === 'system' ? 'system' : 'none',
      sources: sources.map((s) => ({
        id: s.id, name: s.name, type: s.id.startsWith('screen') ? 'screen' : 'window',
        thumb: s.thumbnail?.isEmpty() ? '' : s.thumbnail.toDataURL(),
        icon: s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.toDataURL() : '',
      })),
    };
    let settled = false;
    const settle = (v) => {
      if (settled) return;
      settled = true;
      ipcMain.removeHandler('picker:data');
      ipcMain.removeAllListeners('picker:choose');
      if (v && v.screen && (v.audio === 'system' || v.audio === 'none')) savePrefs({ audioScreen: v.audio });
      resolve(v);
      if (picker && !picker.isDestroyed()) picker.close();
      picker = null;
    };
    ipcMain.removeHandler('picker:data');
    ipcMain.handle('picker:data', () => payload);
    ipcMain.removeAllListeners('picker:choose');
    ipcMain.on('picker:choose', (e, v) => settle(v && v.id ? {
      id: String(v.id),
      screen: String(v.id).startsWith('screen'),
      audio: ['none', 'system', 'app'].includes(v.audio) ? v.audio : 'none',
      audioSource: v.audioSource ? String(v.audioSource) : null,
    } : null));
    picker.on('closed', () => settle(null));
    picker.once('ready-to-show', () => picker.show());
    picker.loadFile(PICKER);
  });
}

/* ---------- IPC ---------- */
const fromLauncher = (e) => { try { return e.senderFrame?.url.startsWith('file:'); } catch (er) { return false; } };

function setupIpc() {
  ipcMain.handle('neron:defaults', () => ({
    defaultServerUrl: config.DEFAULT_SERVER_URL, port: config.PORT, retryMs: config.RETRY_MS,
    version: app.getVersion(), server: serverState, name: userName,
  }));
  ipcMain.handle('neron:server-start', (e) => (fromLauncher(e) ? startHost() : { ok: false, message: 'negado' }));
  ipcMain.handle('neron:server-stop', (e) => (fromLauncher(e) ? stopHost() : { ok: false }));
  ipcMain.handle('neron:server-status', () => serverState);
  ipcMain.handle('neron:probe', (e, url) => (fromLauncher(e) ? probe(url) : { ok: false }));
  ipcMain.handle('neron:open-app', (e, { url, name } = {}) => {
    if (!fromLauncher(e)) return { ok: false };
    if (typeof name === 'string' && name.trim()) { userName = name.trim().slice(0, 20); savePrefs({ name: userName }); }
    return openApp(url);
  });
  ipcMain.on('neron:get-name', (e) => { e.returnValue = userName; });
  ipcMain.on('neron:back', () => showLauncher({ stay: true }));
  ipcMain.handle('neron:app-audio-active', () => !!appCap);
  ipcMain.on('neron:app-audio-stop', () => stopAppAudio());
  ipcMain.on('neron:flash', () => { if (win && !win.isFocused()) win.flashFrame(true); });
}

/* ---------- ciclo de vida ---------- */
app.whenReady().then(() => {
  if (!gotLock) return;
  userName = String(loadPrefs().name || '').slice(0, 20);
  setupSession();
  setupIpc();
  createWindow();
  createTray();
  win.on('focus', () => win.flashFrame(false));
});

app.on('before-quit', (e) => {
  quitting = true;
  stopAppAudio();
  if (srv) {                                // desliga o servidor com calma antes de fechar
    e.preventDefault();
    const s = srv; srv = null;
    s.close().finally(() => app.quit());
  }
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

process.on('uncaughtException', (err) => {
  console.error('[neron] erro inesperado:', err);
  if (!quitting && win) dialog.showErrorBox('NerOn', 'Erro inesperado: ' + (err?.message || err));
});
