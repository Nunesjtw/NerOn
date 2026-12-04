/* arquivo: js/connection.js — Nome, código de acesso, socket.io (com reconexão automática) e servidores ICE (STUN/TURN). */

/* ---------- conexão ---------- */
/* No app desktop o nome vem da tela inicial (electron/launcher); no navegador é pedido numa caixa própria
   (o prompt() nativo não funciona dentro do Electron). */
const desktop = window.neronDesktop || null;
let name = (desktop?.name || localStorage.name || '').trim().slice(0, 20);
if (name) localStorage.name = name;
let code = localStorage.code || '';

/* reconexão infinita: se o servidor cair (ou o host desligar o PC), o app fica tentando a cada poucos segundos */
const socket = io({ autoConnect: false, reconnection: true, reconnectionDelay: 1000, reconnectionDelayMax: 4000, timeout: 10000 });

/* STUN públicos: descobrem o IP público de cada um para o áudio/tela irem direto (P2P) pela internet.
   A sinalização passa pelo túnel do Cloudflare; a mídia não. */
const DEFAULT_ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
let ice = DEFAULT_ICE;
function loadIce() {
  fetch('/ice', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : Promise.reject()))
    .then((j) => { if (Array.isArray(j) && j.length) ice = j; })
    .catch(() => {});
}
loadIce();

let everConnected = false;
async function start() {
  if (!name) {
    const n = await askText({ title: 'Como quer ser chamado?', placeholder: 'Seu nome', maxLength: 20, okText: 'Entrar', required: true });
    name = (n || 'Eu').slice(0, 20);
    localStorage.name = name;
    ui();
  }
  socket.auth = { name, code };
  socket.connect();
}

socket.on('connect', () => {
  if (everConnected) loadIce();             // o servidor pode ter reiniciado com outro TURN
  everConnected = true;
  setNetStatus('ok');
});

socket.on('disconnect', (reason) => {
  /* 'io client disconnect' = nós mesmos fechamos; nos demais casos o socket.io reconecta sozinho */
  if (reason !== 'io client disconnect') setNetStatus('lost');
});

let askingCode = false;
socket.on('connect_error', async (e) => {
  if (e.message === 'code') {                // código de acesso errado/ausente: o socket.io NÃO tenta de novo sozinho
    if (askingCode) return;
    askingCode = true;
    const c = await askText({ title: 'Código de acesso', label: 'Este servidor pede um código para entrar.', placeholder: 'Código', password: true, okText: 'Entrar' });
    askingCode = false;
    if (c === null) return;
    code = c; localStorage.code = c;
    socket.auth = { name, code };
    socket.connect();
    return;
  }
  setNetStatus(everConnected ? 'lost' : 'first');   // servidor fora do ar: o socket.io continua tentando
});

/* envia só se estiver conectado (o socket.io guardaria o evento e mandaria tudo atrasado ao reconectar) */
const emitNow = (...args) => { if (socket.connected) socket.emit(...args); };

/* app desktop: botão discreto para voltar à tela inicial (trocar de servidor / ligar o modo host) */
if (desktop?.backToLauncher) {
  const b = document.createElement('button');
  b.className = 'icon-btn swap'; b.type = 'button';
  b.title = 'Trocar servidor (tela inicial)'; b.setAttribute('aria-label', 'Trocar servidor');
  b.innerHTML = svg('swap', 16);
  b.onclick = () => { leave?.(); desktop.backToLauncher(); };
  $('.brand').append(b);
}
