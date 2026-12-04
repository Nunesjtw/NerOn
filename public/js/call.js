/* arquivo: js/call.js — Entrar e sair de um canal de voz + "Modo Sofá" (chamada de 2 pessoas só de áudio). */

/* ---------- entrar / sair ---------- */
let joinSeq = 0;                                 // cada clique em canal ganha um número; cliques antigos são descartados
let rejoin = null;                               // { name, until }: volta sozinho para a call depois de uma queda
async function join(id) {
  if (id === cur) return;
  if (cur) leave();
  const seq = ++joinSeq;                         // depois do leave() (que também incrementa o contador)
  let stream = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (e) {
    toast('Não consegui acessar o microfone. Você vai entrar só ouvindo.');
  }
  /* clicou em outro canal (ou caiu a conexão) enquanto o microfone abria: descarta este */
  if (seq !== joinSeq || !socket.connected) { stream?.getTracks().forEach((t) => t.stop()); return; }
  micStream = stream;
  if (micStream) micStream.getAudioTracks().forEach((t) => { t.onended = () => toast('O microfone foi desconectado.'); });
  audioCtx();                                  // destrava o áudio (estamos num clique do usuário)
  if (micStream) watch(socket.id, micStream);  // detecta quando EU falo
  cur = id;
  applyAll();
  socket.emit('join', id, (r) => {
    if (seq !== joinSeq || cur !== id) return;  // resposta de um canal que já trocamos
    if (!r || r.error) { toast('Esse canal não existe mais.'); leave(); return; }
    beep('join');
    emitNow('muted', iAmMuted());
    clearMsgs();
    r.messages.forEach((m) => addMsg(m));
    r.peers.forEach((p) => { if (p.id !== socket.id) makePeer(p.id, p.name); });
    if (isMobile()) setPane('call'); else ui();
  });
}

function leave() {
  joinSeq++;                                     // cancela um join que ainda esteja abrindo o microfone
  if (!cur) return;
  beep('leave');
  stopTyping();
  typers.forEach((t) => clearTimeout(t.timer)); typers.clear(); renderTyping();
  emitNow('leave');
  stopShare();
  peers.forEach((p, id) => dropPeer(id));
  [...watchers.keys()].forEach(unwatch);
  micStream?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
  micStream = null; cur = null;
  clearMsgs();
  ui();
}
$('#leave').onclick = () => { rejoin = null; leave(); };

/* caiu a conexão: sai da call localmente (o servidor já nos tirou) e volta sozinho quando reconectar */
socket.on('disconnect', () => {
  const ch = channels.find((c) => c.id === cur);
  if (ch) rejoin = { name: ch.name, until: Date.now() + 5 * 60 * 1000 };
  leave();
});
/* chamado pelo ui.js a cada lista de canais nova (os ids mudam se o servidor reiniciou, então procura pelo nome) */
function tryRejoin() {
  if (!rejoin || cur || !socket.connected) return;
  if (Date.now() > rejoin.until) { rejoin = null; return; }
  const ch = channels.find((c) => c.name === rejoin.name);
  rejoin = null;
  if (ch) join(ch.id);
}

/* ---------- Modo Sofá (Easter Egg) ----------
   Aparece quando há EXATAMENTE 2 pessoas no canal e ninguém está transmitindo vídeo
   (webcam ou compartilhamento de tela). Qualquer vídeo ligado, ou um 3º participante,
   esconde o sofá na hora e o grid normal volta. Chamado pelo ui(), que já roda a cada mudança. */
const videoOn = (stream) => !!stream && stream.getVideoTracks().some((t) => t.enabled && t.readyState === 'live');

function everyoneAudioOnly() {
  if (videoOn(screenStream)) return false;                                    // minha tela / câmera
  for (const p of peers.values()) {
    for (const el of p.els.values()) if (videoOn(el.srcObject)) return false;  // tela / câmera de quem está na call
  }
  return !$('#stage .tile:not([hidden])');                                    // qualquer tile de vídeo visível
}

function shouldShowLounge() {
  const ch = channels.find((c) => c.id === cur);
  return !!ch && ch.members.length === 2 && everyoneAudioOnly();
}

let loungeSig = '';
function renderSeat(seat, member) {
  seat.innerHTML = '';
  const mine = member.id === socket.id;
  const box = avatarBox(member.id, member.name, 64, mine ? iAmMuted() : member.muted);   // anel de fala + ícone de mute
  const body = document.createElement('span');                                               // corpinho: mesma cor do avatar
  body.className = 'lounge-body';
  body.style.background = box.querySelector('.av').style.background;
  const tag = document.createElement('span');
  tag.className = 'lounge-name';
  tag.textContent = mine ? 'você' : member.name;
  seat.append(box, body, tag);
}

/* alterna entre o grid normal e o sofá; devolve true se o sofá está visível */
function updateLounge() {
  const box = $('#audio-lounge-mode');
  const on = shouldShowLounge();
  box.hidden = !on;                                  // visível = display:flex (lounge.css); oculto = display:none
  $('main').classList.toggle('lounge-on', on);
  if (!on) { loungeSig = ''; return false; }
  const ch = channels.find((c) => c.id === cur);
  const hint = $('#lounge-hint');
  if (!hint.firstChild) hint.innerHTML = svg('screen', 16) + '<span>Alguém aperta o botão da tela aí</span>';
  const sig = JSON.stringify(ch.members.map((m) => [m.id, m.name, m.id === socket.id ? iAmMuted() : !!m.muted]));
  if (sig !== loungeSig) {                           // só redesenha quando algo mudou (preserva o glow de fala)
    loungeSig = sig;
    renderSeat($('#seat-left'), ch.members[0]);
    renderSeat($('#seat-right'), ch.members[1]);
  }
  return true;
}
