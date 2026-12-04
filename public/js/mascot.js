/* arquivo: js/mascot.js — Mascote de cristal (v2.2): monta o coelho em camadas e liga os estados aos eventos reais do app.
   idle e piscada são automáticos; curioso quando o mouse chega perto ou você manda mensagem;
   feliz quando alguém entra no seu canal (peer:joined); sonolento após 5 min sem atividade. */

const mascot = window.NerOnMascot2 ? NerOnMascot2.mount($('#bunny'), { base: 'img/mascote/', sleepAfter: 5 * 60 * 1000 }) : null;
if (mascot) {
  socket.on('peer:joined', () => mascot.peerJoined());
  $('#send').addEventListener('click', () => mascot.notice($('#send').getBoundingClientRect().left));
  $('#txt').addEventListener('keydown', (e) => { if (e.key === 'Enter') mascot.notice($('#send').getBoundingClientRect().left); });
}
