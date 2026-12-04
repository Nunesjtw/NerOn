/* arquivo: js/screen-share.js — Compartilhamento de tela e seletor de qualidade (720p/1080p, 30/60 fps). */

/* ---------- compartilhar tela (qualidade escolhida no seletor) ---------- */
const QUALITY = {
  '720-30':  { w: 1280, h: 720,  fps: 30, bps: 3_500_000 },
  '720-60':  { w: 1280, h: 720,  fps: 60, bps: 6_000_000 },
  '1080-30': { w: 1920, h: 1080, fps: 30, bps: 6_000_000 },
  '1080-60': { w: 1920, h: 1080, fps: 60, bps: 12_000_000 },
};
let qkey = '1080-60';
try { const k = localStorage.getItem('q'); if (QUALITY[k]) qkey = k; } catch (e) {}
const QUALITY_LABEL = { '720-30': '720p · 30 fps', '720-60': '720p · 60 fps', '1080-30': '1080p · 30 fps', '1080-60': '1080p · 60 fps' };
let qSig = '';
function renderQuality() {
  const q = $('#q');
  if (!q || qSig === qkey) return;        // ui() chama isto o tempo todo: só redesenha se mudou
  qSig = qkey;
  q.innerHTML = '<b class="dd-label">' + QUALITY_LABEL[qkey] + '</b><span class="dd-chev">' + svg('chev', 16) + '</span>';
}
renderQuality();
Dropdown({
  trigger: $('#q'),
  placement: 'top',
  align: 'center',
  getValue: () => qkey,
  options: () => Object.keys(QUALITY).map((k) => ({ value: k, label: QUALITY_LABEL[k] })),
  onSelect: (k) => {
    qkey = k;
    try { localStorage.setItem('q', qkey); } catch (e) {}
    renderQuality();
    applyQuality();                     // vale na hora, mesmo no meio da transmissão
  },
});
async function applyQuality() {
  const v = screenStream?.getVideoTracks()[0];
  if (!v) return;
  const Q = QUALITY[qkey];
  try { await v.applyConstraints({ width: { ideal: Q.w }, height: { ideal: Q.h }, frameRate: { ideal: Q.fps } }); } catch (e) { console.warn(e); }
  peers.forEach((p) => p.senders.forEach(tune));
}
async function tune(sender) {
  if (sender.track?.kind !== 'video') return;
  const Q = QUALITY[qkey];
  const build = (full) => {
    const q = sender.getParameters();
    q.encodings = q.encodings?.length ? q.encodings : [{}];
    q.encodings[0].maxBitrate = Q.bps;
    q.encodings[0].maxFramerate = Q.fps;
    /* se a tela capturada for maior que o escolhido (ex.: monitor 4K), reduz no envio */
    q.encodings[0].scaleResolutionDownBy = Math.max(1, (sender.track.getSettings().height || Q.h) / Q.h);
    if (full) {
      q.encodings[0].priority = 'high';
      q.encodings[0].networkPriority = 'high';
      q.degradationPreference = 'maintain-resolution';
    }
    return q;
  };
  /* alguns navegadores recusam priority/degradationPreference e aí NADA era aplicado (nem o bitrate):
     tenta completo e, se falhar, só o essencial */
  try { await sender.setParameters(build(true)); }
  catch (e) { try { await sender.setParameters(build(false)); } catch (e2) { console.warn(e2); } }
}

/* Reaproveita os transceivers de tela entre um compartilhamento e outro.
   Antes cada "parar/compartilhar" com removeTrack + addTrack criava m-lines novas no SDP,
   que nunca eram liberadas (o SDP e a memória cresciam a cada vez). */
function sendScreen(p) {
  if (!screenStream) return;
  p.senders = screenStream.getTracks().map((t) => {
    let tx = p.screenTx.find((x) => !x.inUse && x.currentDirection !== 'stopped' && x.receiver.track.kind === t.kind);
    if (tx) {
      tx.sender.replaceTrack(t).catch((e) => console.warn(e));
      try { tx.sender.setStreams?.(screenStream); } catch (e) {}
      tx.direction = 'sendonly';
    } else {
      tx = p.pc.addTransceiver(t, { direction: 'sendonly', streams: [screenStream] });
      p.screenTx.push(tx);
    }
    tx.inUse = true;
    return tx.sender;
  });
  [800, 2500].forEach((ms) => setTimeout(() => p.senders.forEach(tune), ms));
}
function unsendScreen(p) {
  p.screenTx.forEach((tx) => {
    if (!tx.inUse) return;
    tx.inUse = false;
    try { tx.sender.replaceTrack(null).catch(() => {}); tx.direction = 'inactive'; } catch (e) {}
  });
  p.senders = [];
}

let shareBusy = false;
async function toggleShare() {
  if (screenStream) return stopShare();
  if (shareBusy || !cur) return;           // clique duplo enquanto o seletor está aberto
  shareBusy = true;
  const Q = QUALITY[qkey];
  let stream = null;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: { width: { ideal: Q.w }, height: { ideal: Q.h }, frameRate: { ideal: Q.fps } },
      audio: { restrictOwnAudio: true },   // onde houver suporte, não captura o som da própria call (evita eco)
    });
  } catch (e) {
    if (e?.name !== 'NotAllowedError' && e?.name !== 'AbortError') toast('Não foi possível compartilhar a tela.');
  } finally { shareBusy = false; }
  if (!stream) return;
  if (!cur || screenStream) { stream.getTracks().forEach((t) => t.stop()); desktop?.appAudio?.stop(); return; }   // saiu da call com o seletor aberto
  /* app desktop: "Só o som do jogo" chega por fora do getDisplayMedia (sem eco do Discord/call) */
  if (!stream.getAudioTracks().length && desktop?.appAudio) {
    try { const t = await startAppAudioTrack(); if (t) stream.addTrack(t); } catch (e) { console.warn('som do app:', e); stopAppAudio(); }
    if (!cur) { stream.getTracks().forEach((t) => t.stop()); stopAppAudio(); return; }
  }
  screenStream = stream;
  const v = screenStream.getVideoTracks()[0];
  v.contentHint = 'motion';
  v.onended = stopShare;                   // "Parar de compartilhar" do sistema
  const vid = document.createElement('video');
  vid.autoplay = true; vid.muted = true; vid.playsInline = true; vid.srcObject = screenStream;
  const label = document.createElement('span'); label.textContent = 'Sua tela';
  localTile = document.createElement('div');
  localTile.className = 'tile';
  localTile.append(vid, label);
  addFS(localTile, vid);
  $('#stage').append(localTile);
  peers.forEach(sendScreen);
  emitNow('share', true);
  ui();
}
function stopShare() {
  if (!screenStream) return;
  screenStream.getTracks().forEach((t) => { t.onended = null; t.stop(); });
  stopAppAudio();
  peers.forEach(unsendScreen);
  if (localTile) { const v = localTile.querySelector('video'); if (v) v.srcObject = null; localTile.remove(); }
  localTile = null;
  screenStream = null;
  emitNow('share', false);
  ui();
}
$('#share').onclick = toggleShare;
