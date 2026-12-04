/* server.js — Express + Socket.IO do NerOn: canais, presença, sinalização WebRTC e chat.
   Pode rodar sozinho (`npm run server`) ou ser ligado de dentro do Electron (electron/main.js → startServer). */

const path = require('path');
const fs = require('fs');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { randomUUID } = require('crypto');

// imagens do chat: só formatos seguros (sem SVG) e com teto de tamanho
const IMG_RE = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const IMG_MAX = 2_500_000;        // caracteres do data URL (~1,8 MB de imagem)
const IMG_HISTORY = 10;           // imagens guardadas por canal (todo o histórico vai para quem entra; pelo túnel, menos é mais)
const MSG_HISTORY = 100;
const MAX_CHANNELS = 30;          // evita criação infinita de canais
const STATUS_DEFAULT = 'Online';

const DEFAULT_STUN = ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'];

/* Pasta public/: absoluta (não depende da pasta de onde o processo foi aberto).
   Dentro do .exe o Electron passa o caminho certo (app.asar.unpacked/public). */
function resolvePublicDir(custom) {
  const candidates = [custom, path.join(__dirname, 'public')].filter(Boolean);
  return candidates.find((p) => { try { return fs.statSync(path.join(p, 'index.html')).isFile(); } catch (e) { return false; } }) || candidates[candidates.length - 1];
}

function createApp(opts = {}) {
  const ACCESS_CODE = opts.accessCode ?? process.env.ACCESS_CODE ?? '';
  const publicDir = resolvePublicDir(opts.publicDir);

  const app = express();
  app.disable('x-powered-by');
  const server = http.createServer(app);
  // maxHttpBufferSize: imagens viajam em Base64 pelo WebSocket, então o limite padrão (1 MB) é pequeno demais
  const io = new Server(server, { maxHttpBufferSize: 4e6, pingInterval: 20000, pingTimeout: 25000 });

  app.use(express.static(publicDir));

  // usado pelo app desktop para saber se o servidor está no ar ("Aguardando o servidor…")
  app.get('/health', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ app: 'neron', ok: true, users: io.engine.clientsCount });
  });

  app.get('/ice', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const list = [{ urls: DEFAULT_STUN }];
    if (process.env.TURN_URL) {
      list.push({
        urls: process.env.TURN_URL.split(',').map((s) => s.trim()).filter(Boolean),
        username: process.env.TURN_USER,
        credential: process.env.TURN_PASS,
      });
    }
    res.json(list);
  });

  // canais ficam em memória (reiniciar o servidor volta ao padrão)
  const channels = new Map();
  const addChannel = (name) => {
    const id = randomUUID().slice(0, 8);
    channels.set(id, { id, name, members: new Map(), messages: [] });
    return id;
  };
  addChannel('Geral');
  addChannel('Jogos');

  const snapshot = () =>
    [...channels.values()].map((c) => ({
      id: c.id,
      name: c.name,
      // muted: cada pessoa avisa quando muta; todos veem o ícone de microfone cortado
      members: [...c.members].map(([id, name]) => ({ id, name, muted: !!io.sockets.sockets.get(id)?.data.muted })),
    }));
  const broadcast = () => io.emit('channels', snapshot());

  // quem está online (todos os conectados) e o status de atividade de cada um
  const usersSnapshot = () =>
    [...io.sockets.sockets.values()].map((s) => ({ id: s.id, name: s.data.name, status: s.data.status || STATUS_DEFAULT }));
  const broadcastUsers = () => io.emit('users', usersSnapshot());

  io.use((socket, next) => {
    if (ACCESS_CODE && socket.handshake.auth?.code !== ACCESS_CODE) return next(new Error('code'));
    next();
  });

  io.on('connection', (socket) => {
    socket.data.name = String(socket.handshake.auth?.name || 'Anônimo').trim().slice(0, 20) || 'Anônimo';
    socket.data.status = STATUS_DEFAULT;
    socket.data.room = null;
    socket.emit('channels', snapshot());
    broadcastUsers();

    /* Um handler que lança exceção derrubaria o processo inteiro (e a call de todo mundo).
       on() protege cada evento contra payload malformado. */
    const on = (ev, fn) => socket.on(ev, (...args) => {
      try { fn(...args); } catch (e) { console.warn('[neron] evento "' + ev + '" ignorado:', e.message); }
    });

    const leave = () => {
      const ch = channels.get(socket.data.room);
      if (!ch) return;
      socket.to(ch.id).emit('typing', { id: socket.id, name: socket.data.name, on: false });  // quem sai não fica "digitando"
      ch.members.delete(socket.id);
      socket.leave(ch.id);
      socket.to(ch.id).emit('peer:left', socket.id);
      socket.data.room = null;
      socket.data.muted = false;
      broadcast();
    };

    on('create', (name) => {
      const clean = String(name || '').trim().slice(0, 24);
      if (!clean || channels.size >= MAX_CHANNELS) return;
      if ([...channels.values()].some((c) => c.name.toLowerCase() === clean.toLowerCase())) return;   // sem nomes repetidos
      addChannel(clean);
      broadcast();
    });

    on('join', (id, cb) => {
      const reply = typeof cb === 'function' ? cb : () => {};
      const ch = channels.get(String(id));
      if (!ch) return reply({ error: 'not-found' });                    // antes o cliente ficava esperando para sempre
      if (socket.data.room === ch.id) return reply({ peers: [...ch.members].filter(([pid]) => pid !== socket.id).map(([pid, name]) => ({ id: pid, name })), messages: ch.messages });
      leave();
      const peers = [...ch.members].map(([pid, name]) => ({ id: pid, name }));
      ch.members.set(socket.id, socket.data.name);
      socket.join(ch.id);
      socket.data.room = ch.id;
      reply({ peers, messages: ch.messages });
      socket.to(ch.id).emit('peer:joined', { id: socket.id, name: socket.data.name });
      broadcast();
    });

    on('leave', leave);

    // status de atividade: "Codando", "Jogando", "Focado" ou texto livre (até 24 letras)
    on('status', (s) => {
      socket.data.status = String(s || '').trim().slice(0, 24) || STATUS_DEFAULT;
      broadcastUsers();
    });

    // "fulano está digitando": só repassa para quem está na mesma call
    on('typing', (v) => {
      if (socket.data.room) socket.to(socket.data.room).emit('typing', { id: socket.id, name: socket.data.name, on: !!v });
    });

    on('muted', (m) => {
      const next = !!m;
      if (socket.data.muted === next) return;
      socket.data.muted = next;
      if (socket.data.room) broadcast();
    });

    /* Sinalização WebRTC: só entre pessoas do MESMO canal.
       Antes, `to` podia ser qualquer id — inclusive o id de um canal (io.to(canal) mandava para a sala toda). */
    on('signal', (msg) => {
      if (!msg || typeof msg !== 'object' || !socket.data.room) return;
      const target = io.sockets.sockets.get(String(msg.to));
      if (!target || target.id === socket.id || target.data.room !== socket.data.room) return;
      target.emit('signal', { from: socket.id, data: msg.data });
    });

    on('share', (v) => {
      if (socket.data.room) socket.to(socket.data.room).emit('peer:share', { id: socket.id, on: !!v });
    });

    // aceita texto puro (string) ou { text, image } — image é um data URL em Base64
    on('chat', (payload) => {
      const ch = channels.get(socket.data.room);
      if (!ch) return;
      const p = typeof payload === 'string' ? { text: payload } : payload && typeof payload === 'object' ? payload : {};
      const clean = String(p.text || '').trim().slice(0, 1000);
      const image = typeof p.image === 'string' && p.image.length <= IMG_MAX && IMG_RE.test(p.image) ? p.image : null;
      if (!clean && !image) return;
      const msg = { name: socket.data.name, text: clean, t: Date.now() };
      if (image) {
        msg.image = image;
        const withImg = ch.messages.filter((m) => m.image);
        if (withImg.length >= IMG_HISTORY) ch.messages.splice(ch.messages.indexOf(withImg[0]), 1);
      }
      ch.messages.push(msg);
      if (ch.messages.length > MSG_HISTORY) ch.messages.shift();
      io.to(ch.id).emit('chat', msg);
    });

    socket.on('disconnect', () => { leave(); broadcastUsers(); });
  });

  return { app, server, io, publicDir };
}

/* Liga o servidor. Resolve com { port, close() } ou rejeita com o erro (ex.: EADDRINUSE = porta ocupada). */
function startServer(opts = {}) {
  const port = Number(opts.port || process.env.PORT || 3000);
  const host = opts.host;                    // padrão: todas as interfaces (o cloudflared aponta para localhost:3000)
  const { server, io, publicDir } = createApp(opts);
  return new Promise((resolve, reject) => {
    const onError = (err) => { server.removeListener('listening', onListening); reject(err); };
    const onListening = () => {
      server.removeListener('error', onError);
      server.on('error', (e) => console.error('[neron] erro no servidor:', e));
      const sockets = new Set();
      server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
      resolve({
        port,
        publicDir,
        io,
        close: () => new Promise((done) => {
          io.close();                                     // derruba os sockets do Socket.IO
          sockets.forEach((s) => s.destroy());            // e conexões HTTP presas (keep-alive) — senão a porta não libera
          server.close(() => done());
          setTimeout(done, 1500);
        }),
      });
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}

module.exports = { startServer, createApp };

// `node server.js` (ou `npm run server`): continua funcionando como antes, sem Electron
if (require.main === module) {
  startServer()
    .then(({ port }) => console.log('NerOn rodando em http://localhost:' + port))
    .catch((e) => {
      if (e.code === 'EADDRINUSE') console.error('A porta ' + (process.env.PORT || 3000) + ' já está em uso. Feche o outro servidor e tente de novo.');
      else console.error(e);
      process.exit(1);
    });
}
