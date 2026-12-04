/* Mascote do NerOn v2: rig em camadas + máquina de estados.
   Estados: idle (CSS), blink, curious, happy, sleepy. Só transform e opacity; WAAPI para estados (interrompível).
   API:
     const m = NerOnMascot2.mount(el, { sleepAfter: 300000 })
     m.peerJoined()        → happy   (ligar ao evento real de entrada na chamada)
     m.activity()          → acorda / reinicia o relógio de inatividade
     m.notice(x, y)        → curious na direção do ponto (opcional; o ponteiro próximo já dispara)
     m.state               → estado atual
   Para revisão: m.play('blink' | 'curious' | 'happy' | 'sleepy' | 'wake') */
(function () {
  'use strict';
  var OUT = 'cubic-bezier(.23, 1, .32, 1)', INOUT = 'cubic-bezier(.77, 0, .175, 1)';
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var ASSETS = window.NERON_MASCOT2_ASSETS || {};
  var instances = [];

  function el(tag, cls, parent) { var e = document.createElement(tag); if (cls) e.className = cls; if (parent) parent.appendChild(e); return e; }
  function img(name, cls, parent, base) { var i = el('img', cls, parent); i.alt = ''; i.decoding = 'async'; i.src = ASSETS[name] || (base + name + '.webp'); return i; }

  function mount(root, opts) {
    opts = opts || {};
    var base = opts.base || root.getAttribute('data-base') || 'rig/';
    try { base = new URL(base, document.baseURI).href; } catch (e) {}   // absoluto: a máscara em var() CSS resolveria relativo à folha de estilo
    root.classList.add('m2');
    var fallback = root.querySelector('img'); if (fallback) fallback.classList.add('m2-fallback');
    root.style.setProperty('--m2-head-mask', 'url("' + (ASSETS.cabeca || (base + 'cabeca.webp')) + '")');
    var rig = el('div', 'm2-rig', root);
    var torsoS = el('div', 'p m2-torso-s', rig), torso = el('div', 'p m2-torso', torsoS);
    img('corpo', '', torso, base);
    img('luz-corpo', 'm2-core c2', torso, base);
    var glowBody = img('brilho-corpo', 'm2-glow', torso, base);
    img('pata-e', '', torso, base);
    var headS = el('div', 'p m2-head-s', torso), head = el('div', 'p m2-head', headS);
    var earPS = el('div', 'p m2-ear-p-s', head), earP = el('div', 'p m2-ear-p', earPS); img('orelha-p', '', earP, base);
    var earCS = el('div', 'p m2-ear-c-s', head), earC = el('div', 'p m2-ear-c', earCS); img('orelha-c', '', earC, base);
    img('cabeca', '', head, base);
    img('luz-cabeca', 'm2-core c1', head, base);
    var glowHead = img('brilho-cabeca', 'm2-glow', head, base);
    var eyeL = el('div', 'p m2-eye-l', head); img('olho-e', '', eyeL, base);
    var eyeR = el('div', 'p m2-eye-r', head); img('olho-d', '', eyeR, base);
    el('i', '', el('div', 'p m2-glint', head));
    img('pontos-a', 'm2-dots a', torso, base); img('pontos-b', 'm2-dots b', torso, base);
    var pawC = el('div', 'p m2-paw-c', rig); img('pata-c', '', pawC, base);
    // troca a imagem única pelo rig só quando todas as camadas estiverem decodificadas (sem piscar em branco)
    rig.style.opacity = '0';
    Promise.all(Array.prototype.map.call(rig.querySelectorAll('img'), function (i) { return i.decode ? i.decode().catch(function () {}) : null; }))
      .then(function () { rig.style.opacity = ''; if (fallback) fallback.remove(); root.classList.add('live'); });

    var m = {
      root: root, state: 'idle', anims: [], blinkT: 0, sleepT: 0, curiousAt: 0,
      parts: { rig: rig, torsoS: torsoS, headS: headS, earCS: earCS, earPS: earPS, eyes: [eyeL, eyeR], pawC: pawC, glow: [glowHead, glowBody] },
      sleepAfter: opts.sleepAfter || 300000
    };
    function run(target, frames, o) { var a = target.animate(frames, o); m.anims.push(a); a.finished.then(function () { m.anims = m.anims.filter(function (x) { return x !== a; }); }, function () {}); return a; }
    function clearState() { m.anims.forEach(function (a) { a.cancel(); }); m.anims = []; }
    function setState(s) { m.state = s; root.setAttribute('data-state', s); if (opts.onState) opts.onState(s); }

    /* ---------- piscada: intervalos variados, às vezes dupla; fecha rápido, abre suave ---------- */
    function blink() {
      if (reduce.matches || document.hidden || m.state === 'sleepy' || m.state === 'happy') return;
      var twice = Math.random() < 0.15;
      m.parts.eyes.forEach(function (e) {
        e.animate([
          { transform: 'scaleY(1)' }, { transform: 'scaleY(.3)', offset: .28 }, { transform: 'scaleY(.3)', offset: .42 }, { transform: 'scaleY(1)' }
        ], { duration: 300, easing: INOUT, iterations: twice ? 2 : 1 });
      });
    }
    function scheduleBlink() { clearTimeout(m.blinkT); m.blinkT = setTimeout(function () { blink(); scheduleBlink(); }, 3500 + Math.random() * 4500); }

    /* ---------- curioso: inclina para o lado do estímulo, uma orelha levanta, pausa, volta ---------- */
    function curious(dir) {
      if (m.state !== 'idle') return;
      var now = Date.now(); if (now - m.curiousAt < 9000) return; m.curiousAt = now;
      setState('curious'); clearState();
      if (reduce.matches) { setTimeout(function () { setState('idle'); }, 400); return; }
      var d = dir < 0 ? -1 : 1;
      var tilt = 4.2 * d;
      run(m.parts.headS, [
        { transform: 'rotate(0deg)' }, { transform: 'rotate(' + tilt + 'deg)', offset: .18 }, { transform: 'rotate(' + tilt + 'deg)', offset: .72 }, { transform: 'rotate(0deg)' }
      ], { duration: 1700, easing: OUT });
      run(m.parts.earCS, [
        { transform: 'rotate(0deg)' }, { transform: 'rotate(-5deg)', offset: .2 }, { transform: 'rotate(-4deg)', offset: .7 }, { transform: 'rotate(0deg)' }
      ], { duration: 1650, delay: 90, easing: OUT });
      var a = run(m.parts.earPS, [
        { transform: 'rotate(0deg)' }, { transform: 'rotate(1.5deg)', offset: .3 }, { transform: 'rotate(0deg)' }
      ], { duration: 1500, delay: 160, easing: INOUT });
      a.finished.then(function () { if (m.state === 'curious') setState('idle'); }, function () {});
    }

    /* ---------- feliz: luz lidera; orelhas e pulinho juntos; patinha bate duas vezes; cabeça balança; volta ---------- */
    function happy() {
      wakeSilently();
      setState('happy'); clearState();
      m.parts.glow.forEach(function (g) {
        run(g, [{ opacity: 0 }, { opacity: .85, offset: .16 }, { opacity: .85, offset: .4 }, { opacity: 0 }], { duration: 1400, easing: 'ease-out' });
      });
      if (reduce.matches) { setTimeout(function () { setState('idle'); }, 1400); return; }
      run(m.parts.earCS, [
        { transform: 'rotate(0deg)' }, { transform: 'rotate(-7deg)', offset: .25, easing: OUT }, { transform: 'rotate(-6deg)', offset: .6 }, { transform: 'rotate(1deg)', offset: .8 }, { transform: 'rotate(0deg)' }
      ], { duration: 1100, delay: 60, easing: INOUT });
      run(m.parts.earPS, [
        { transform: 'rotate(0deg)' }, { transform: 'rotate(4deg)', offset: .25, easing: OUT }, { transform: 'rotate(3deg)', offset: .6 }, { transform: 'rotate(0deg)' }
      ], { duration: 1050, delay: 100, easing: INOUT });
      run(m.parts.torsoS, [
        { transform: 'translateY(0) scale(1, 1)' },
        { transform: 'translateY(-8px) scale(.995, 1.012)', offset: .3, easing: INOUT },
        { transform: 'translateY(0) scale(1.012, .985)', offset: .62, easing: OUT },
        { transform: 'translateY(0) scale(1, 1)' }
      ], { duration: 560, delay: 40, easing: OUT });
      run(m.parts.pawC, [
        { transform: 'translateY(0) rotate(0deg)' },
        { transform: 'translateY(-5px) rotate(-5deg)', offset: .22 }, { transform: 'translateY(0) rotate(0deg)', offset: .44 },
        { transform: 'translateY(-3px) rotate(-3deg)', offset: .66 }, { transform: 'translateY(0) rotate(0deg)' }
      ], { duration: 620, delay: 180, easing: OUT });
      m.parts.eyes.forEach(function (e) {
        run(e, [{ transform: 'scaleY(1)' }, { transform: 'scaleY(.55)', offset: .3 }, { transform: 'scaleY(.55)', offset: .6 }, { transform: 'scaleY(1)' }], { duration: 700, delay: 60, easing: OUT });
      });
      var a = run(m.parts.headS, [
        { transform: 'rotate(0deg)' }, { transform: 'rotate(2.5deg)', offset: .3 }, { transform: 'rotate(-1.2deg)', offset: .62 }, { transform: 'rotate(0deg)' }
      ], { duration: 900, delay: 120, easing: INOUT });
      a.finished.then(function () { if (m.state === 'happy') { setState('idle'); armSleep(); } }, function () {});
    }

    /* ---------- sonolento: olhos semicerram, orelhas caem, cabeça pende, brilho baixa, respiração lenta ---------- */
    var sleepAnims = [];
    function sleepy() {
      if (m.state === 'sleepy') return;
      setState('sleepy'); clearState(); root.classList.add('is-sleepy');
      var o = { duration: 1400, easing: INOUT, fill: 'forwards' };
      sleepAnims = [
        m.parts.rig.animate([{ opacity: 1 }, { opacity: .7 }], { duration: 1800, easing: 'ease-out', fill: 'forwards' })
      ];
      if (!reduce.matches) {
        sleepAnims.push(
          m.parts.eyes[0].animate([{ transform: 'scaleY(1)' }, { transform: 'scaleY(.42)' }], o),
          m.parts.eyes[1].animate([{ transform: 'scaleY(1)' }, { transform: 'scaleY(.42)' }], o),
          m.parts.earCS.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(6deg)' }], { duration: 1600, delay: 200, easing: INOUT, fill: 'forwards' }),
          m.parts.earPS.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(-4deg)' }], { duration: 1600, delay: 300, easing: INOUT, fill: 'forwards' }),
          m.parts.headS.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(3deg)' }], { duration: 2000, delay: 100, easing: INOUT, fill: 'forwards' }),
          m.parts.torsoS.animate([{ transform: 'scale(1, 1)' }, { transform: 'scale(.995, 1.02)' }], { duration: 3300, delay: 1400, easing: 'ease-in-out', iterations: Infinity, direction: 'alternate' })
        );
      }
    }
    function wakeSilently() {
      if (m.state !== 'sleepy') return;
      root.classList.remove('is-sleepy');
      sleepAnims.forEach(function (a) {
        if (!a.effect) return;
        var t = a.effect.getComputedTiming();
        if (t.iterations === Infinity) { a.cancel(); return; }
        a.updatePlaybackRate(-2.6);            // volta pelo mesmo caminho, mais rápido que a ida
      });
      var keep = sleepAnims; sleepAnims = [];
      setTimeout(function () { keep.forEach(function (a) { a.cancel(); }); }, 900);
      setState('idle');
    }
    function wake() { if (m.state !== 'sleepy') return; wakeSilently(); setTimeout(function () { curious(-1); }, 650); }

    /* ---------- relógio de inatividade ---------- */
    function armSleep() { clearTimeout(m.sleepT); m.sleepT = setTimeout(sleepy, m.sleepAfter); }
    function activity() { if (Date.now() < (m.quietUntil || 0)) return; if (m.state === 'sleepy') wake(); armSleep(); }

    /* ---------- ponteiro próximo → curioso (só com mouse; respeita a frequência com intervalo mínimo) ---------- */
    var fine = window.matchMedia('(hover: hover) and (pointer: fine)');
    document.addEventListener('pointermove', function (e) {
      activity();
      if (!fine.matches) return;
      var r = root.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      if (Math.hypot(e.clientX - cx, e.clientY - cy) < Math.max(180, r.width)) curious(e.clientX < cx ? -1 : 1);
    }, { passive: true });
    ['keydown', 'pointerdown', 'wheel'].forEach(function (t) { document.addEventListener(t, activity, { passive: true }); });

    document.addEventListener('visibilitychange', function () {
      root.classList.toggle('is-paused', document.hidden);
      if (document.hidden) { clearTimeout(m.blinkT); } else { scheduleBlink(); }
    });

    scheduleBlink(); armSleep();
    if (opts.members) {
      var known = opts.members.children.length;
      new MutationObserver(function () {
        var n = opts.members.children.length;
        if (n > known) happy();
        known = n;
      }).observe(opts.members, { childList: true });
    }
    m.peerJoined = happy;
    m.activity = activity;
    m.notice = function (x) { var r = root.getBoundingClientRect(); curious(x < r.left + r.width / 2 ? -1 : 1); };
    m.play = function (s) {
      if (s === 'blink') blink();
      else if (s === 'curious') { m.curiousAt = 0; if (m.state === 'sleepy') wakeSilently(); curious(-1); }
      else if (s === 'happy') happy();
      else if (s === 'sleepy') { clearTimeout(m.sleepT); m.quietUntil = Date.now() + 2500; sleepy(); }
      else if (s === 'wake') wake();
    };
    instances.push(m);
    return m;
  }

  window.NerOnMascot2 = { mount: mount, all: instances };
})();
