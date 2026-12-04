/* arquivo: js/webrtc.js — Conexões WebRTC entre os participantes (pares, sinalização e faixas recebidas).
   Padrão "perfect negotiation": os dois lados podem renegociar (ex.: ao ligar/desligar a tela) sem colisão. */

/* ---------- WebRTC (peer a peer) ---------- */
const memberOf = (id) => channels.find((c) => c.id === cur)?.members.find((m) => m.id === id);

function makePeer(id, pname) {
  if (peers.has(id)) return peers.get(id);
  const pc = new RTCPeerConnection({ iceServers: ice, iceCandidatePoolSize: 2 });
  const p = {
    id, pc, name: pname, vol: getVol(pname), mic: null,
    polite: socket.id < id, making: false, ignore: false, answerPending: false,
    els: new Map(), senders: [], screenTx: [], restartT: null,
  };
  peers.set(id, p);

  pc.onicecandidate = (e) => { if (e.candidate) emitNow('signal', { to: id, data: { candidate: e.candidate } }); };
  pc.onnegotiationneeded = async () => {
    try {
      p.making = true;
      await pc.setLocalDescription();
      emitNow('signal', { to: id, data: { description: pc.localDescription } });
    } catch (e) { console.error(e); } finally { p.making = false; }
  };
  pc.ontrack = (e) => addRemote(p, e);

  /* pela internet a rota pode cair (troca de Wi-Fi, NAT que expira…): reinicia o ICE em vez de deixar a call muda */
  const healthCheck = () => {
    clearTimeout(p.restartT);
    const st = pc.iceConnectionState;
    if (st === 'failed') { try { pc.restartIce(); } catch (e) {} }
    else if (st === 'disconnected') p.restartT = setTimeout(() => { if (pc.iceConnectionState === 'disconnected') try { pc.restartIce(); } catch (e) {} }, 4000);
  };
  pc.oniceconnectionstatechange = healthCheck;
  pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') healthCheck(); };

  if (micStream) micStream.getTracks().forEach((t) => pc.addTrack(t, micStream));
  else pc.addTransceiver('audio', { direction: 'recvonly' });
  if (screenStream) sendScreen(p);
  return p;
}

function disposeEl(el) {
  try { el.pause(); } catch (e) {}
  el.srcObject = null;                    // solta o stream (senão fica preso na memória mesmo fora do DOM)
  el.tile?.remove();
}

function dropPeer(id) {
  const p = peers.get(id);
  if (!p) return;
  clearTimeout(p.restartT);
  p.pc.ontrack = p.pc.onicecandidate = p.pc.onnegotiationneeded = p.pc.oniceconnectionstatechange = p.pc.onconnectionstatechange = null;
  p.pc.close();
  unwatch(id);
  rtt.delete(id);
  p.els.forEach(disposeEl);
  p.els.clear();
  peers.delete(id);
  const t = typers.get(id);               // quem saiu não fica "digitando…"
  if (t) { clearTimeout(t.timer); typers.delete(id); renderTyping(); }
  ui();
}

socket.on('peer:joined', (p) => {
  if (!cur) return;                       // evento atrasado de um canal que já deixamos
  makePeer(p.id, p.name);
  beep('join');
});
socket.on('peer:left', (id) => { if (peers.has(id)) beep('leave'); dropPeer(id); });
socket.on('peer:share', ({ id, on }) => {
  const p = peers.get(id);
  if (!p || on) return;
  p.els.forEach((el, sid) => { if (el.tile.dataset.screen) { disposeEl(el); p.els.delete(sid); } });
  ui();
});

socket.on('signal', async ({ from, data }) => {
  if (!data) return;
  /* só aceita sinal de quem está no MEU canal; antes um ICE atrasado de alguém que já saiu
     criava uma conexão "fantasma" (com o microfone ligado) que nunca era fechada */
  let p = peers.get(from);
  if (!p) {
    const m = cur && memberOf(from);
    if (!m) return;
    p = makePeer(from, m.name);
  }
  const pc = p.pc;
  try {
    if (data.description) {
      const d = data.description;
      /* answerPending: a resposta anterior ainda está sendo aplicada (setRemoteDescription é assíncrono).
         Sem isso, uma oferta que chegava logo atrás da resposta era vista como "colisão" e descartada pelo
         lado impolite — e a renegociação travava (ex.: os dois ligando a tela ao mesmo tempo). */
      const ready = !p.making && (pc.signalingState === 'stable' || p.answerPending);
      const collision = d.type === 'offer' && !ready;
      p.ignore = !p.polite && collision;
      if (p.ignore) return;
      p.answerPending = d.type === 'answer';
      try { await pc.setRemoteDescription(d); } finally { p.answerPending = false; }
      if (d.type === 'offer') {
        await pc.setLocalDescription();
        emitNow('signal', { to: from, data: { description: pc.localDescription } });
      }
    } else if (data.candidate) {
      try { await pc.addIceCandidate(data.candidate); } catch (e) { if (!p.ignore && pc.signalingState !== 'closed') console.warn('ICE ignorado:', e.message); }
    }
  } catch (e) { console.error(e); }
});

function addRemote(p, e) {
  const s = e.streams[0];
  if (!s || !peers.has(p.id)) return;
  let el = p.els.get(s.id);
  if (!el) {
    el = document.createElement('video');
    el.autoplay = true; el.playsInline = true; el.muted = deaf;
    el.volume = p.vol;
    el.srcObject = s;
    /* o 1º stream só de áudio é o microfone; o áudio de tela vem junto com vídeo e não conta como "fala" */
    if (e.track.kind === 'audio' && !p.mic && !s.getVideoTracks().length) { p.mic = s; watch(p.id, s); }
    const tile = document.createElement('div');
    tile.className = 'tile'; tile.hidden = true;
    const label = document.createElement('span');
    label.textContent = p.name;
    tile.append(el, label);
    addFS(tile, el);
    $('#stage').append(tile);
    el.tile = tile;
    p.els.set(s.id, el);
    s.onremovetrack = () => {
      if (!s.getVideoTracks().length) tile.hidden = true;
      if (!s.getTracks().length && p.els.get(s.id) === el) { disposeEl(el); p.els.delete(s.id); }
      ui();
    };
    el.play?.().catch(() => {});          // garante o play mesmo se o autoplay demorar
  }
  if (e.track.kind === 'video') {
    el.tile.hidden = false; el.tile.dataset.screen = '1';
    e.track.onunmute = () => { el.tile.hidden = false; ui(); };
  }
  ui();
}
