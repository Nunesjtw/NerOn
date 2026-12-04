/* arquivo: js/app-audio.js — Som "só do jogo/app" no compartilhamento de tela (app desktop no Windows).
   O Electron captura só o processo da janela escolhida e manda PCM 16 bits estéreo 48 kHz;
   aqui isso vira uma faixa de áudio (AudioWorklet → MediaStream) que vai junto com a tela.
   Assim o Discord e as vozes da call NÃO entram na transmissão (sem eco). */

const PCM_WORKLET = `
class NeronPcm extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Float32Array(48000 * 2);     // 1 s de folga (estéreo intercalado)
    this.r = 0; this.w = 0; this.n = 0;
    this.port.onmessage = (e) => this.push(e.data);
  }
  push(i16) {
    const cap = this.buf.length;
    for (let k = 0; k < i16.length; k++) { this.buf[this.w] = i16[k] / 32768; this.w = (this.w + 1) % cap; }
    this.n = Math.min(cap, this.n + i16.length);
    /* acumulou atraso (>200 ms)? descarta o excesso para o som não ficar "atrás" da imagem */
    if (this.n > 48000 * 2 * 0.2) {
      let drop = this.n - 48000 * 2 * 0.06;
      drop -= drop % 2;
      this.r = (this.r + drop) % cap; this.n -= drop;
    }
  }
  process(inputs, outputs) {
    const L = outputs[0][0], R = outputs[0][1] || L, cap = this.buf.length;
    for (let i = 0; i < L.length; i++) {
      if (this.n >= 2) { L[i] = this.buf[this.r]; R[i] = this.buf[(this.r + 1) % cap]; this.r = (this.r + 2) % cap; this.n -= 2; }
      else { L[i] = 0; R[i] = 0; }                // jogo em silêncio: o Windows nem manda dados
    }
    return true;
  }
}
registerProcessor('neron-pcm', NeronPcm);`;

let appAudio = null;   // { ctx, node, off, track }

/* chamado logo depois do getDisplayMedia: se o main iniciou a captura do app, devolve a faixa de áudio */
async function startAppAudioTrack() {
  const A = desktop?.appAudio;
  if (!A || !(await A.active())) return null;
  const ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
  const url = URL.createObjectURL(new Blob([PCM_WORKLET], { type: 'application/javascript' }));
  try { await ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
  const node = new AudioWorkletNode(ctx, 'neron-pcm', { numberOfInputs: 0, outputChannelCount: [2] });
  const dest = ctx.createMediaStreamDestination();
  node.connect(dest);                              // só para a transmissão — não toca no seu alto-falante
  let rest = new Uint8Array(0);
  const off = A.onData((chunk) => {
    let u8 = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
    if (rest.length) { const m = new Uint8Array(rest.length + u8.length); m.set(rest); m.set(u8, rest.length); u8 = m; }
    const usable = u8.length - (u8.length % 4);    // 4 bytes = 1 quadro estéreo de 16 bits
    rest = u8.slice(usable);
    if (!usable) return;
    const i16 = new Int16Array(u8.buffer.slice(u8.byteOffset, u8.byteOffset + usable));
    node.port.postMessage(i16, [i16.buffer]);
  });
  ctx.resume().catch(() => {});
  appAudio = { ctx, node, off, track: dest.stream.getAudioTracks()[0] };
  appAudio.track.contentHint = 'music';
  return appAudio.track;
}

function stopAppAudio() {
  const a = appAudio;
  appAudio = null;
  desktop?.appAudio?.stop();
  if (!a) return;
  try { a.off(); } catch (e) {}
  try { a.node.port.close(); a.node.disconnect(); } catch (e) {}
  try { a.track.stop(); } catch (e) {}
  a.ctx.close().catch(() => {});
}

desktop?.appAudio?.onEnd((reason) => {
  if (reason === 'unsupported') toast('Não deu para pegar só o som do jogo neste PC. A tela segue sem som — tente "Todo o som do PC".');
  else if (appAudio && screenStream) toast('O programa compartilhado fechou o áudio.');
});
