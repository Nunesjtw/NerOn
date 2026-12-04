/* arquivo: js/controls.js — Botões de microfone e de áudio (mutar / ensurdecer). */

/* ---------- microfone e áudio ---------- */
/* sem microfone (entrou "só ouvindo") conta como mutado para os outros também */
const iAmMuted = () => muted || deaf || (!!cur && !micStream);
function applyAll() {
  micStream?.getAudioTracks().forEach((t) => (t.enabled = !muted && !deaf));
  peers.forEach((p) => p.els.forEach((el) => (el.muted = deaf)));
  if (cur) emitNow('muted', iAmMuted());   // avisa os outros para mostrarem o microfone cortado
  ui();
}
$('#mic').onclick = () => { if (deaf) { deaf = false; muted = false; } else muted = !muted; applyAll(); };
$('#deaf').onclick = () => { deaf = !deaf; applyAll(); };
