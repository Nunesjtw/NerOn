/* arquivo: js/diagnostics.js — Diagnóstico no console (F12): resolução, fps e limites de envio.
   Desligado por padrão (antes logava a cada 3s para sempre). Para ligar: no console, localStorage.debug = '1' e recarregue. */

/* ---------- diagnóstico (aparece no console, F12) ---------- */
if (localStorage.debug === '1') {
  setInterval(async () => {
    const v = screenStream?.getVideoTracks()[0];
    if (v) {
      const s = v.getSettings();
      console.log('captura:', s.width + 'x' + s.height, s.frameRate + 'fps');
    }
    for (const p of peers.values()) {
      try {
        (await p.pc.getStats()).forEach((r) => {
          if (r.type === 'outbound-rtp' && r.kind === 'video')
            console.log('envio:', r.frameWidth + 'x' + r.frameHeight, r.framesPerSecond + 'fps', 'limite:', r.qualityLimitationReason, 'codec:', r.encoderImplementation);
          if (r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded')
            console.log('rota', p.name + ':', 'rtt', Math.round((r.currentRoundTripTime || 0) * 1000) + 'ms');
        });
      } catch (e) {}
    }
  }, 3000);
}
