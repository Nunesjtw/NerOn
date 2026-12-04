/* electron/launcher.js — Tela inicial: Modo Host (liga o servidor neste PC) e Modo Cliente (entra pelo link do túnel).
   Tudo fica salvo no localStorage: nome, último link, último modo e "ligar servidor sozinho". */
(() => {
  const $ = (s) => document.querySelector(s);
  const D = window.neronDesktop;
  const params = new URLSearchParams(location.search);
  const store = {
    get: (k, d = '') => { try { return localStorage.getItem('neron.' + k) ?? d; } catch (e) { return d; } },
    set: (k, v) => { try { localStorage.setItem('neron.' + k, v); } catch (e) {} },
  };

  let defaults = { defaultServerUrl: '', port: 3000, retryMs: 3000 };
  let waitTimer = null, waitTries = 0, waitingFor = null, opening = false;

  /* ---------- nome ---------- */
  const nameInput = $('#name');
  function getName() {
    const n = nameInput.value.trim().slice(0, 20);
    if (!n) {
      nameInput.classList.add('invalid');
      nameInput.focus();
      return null;
    }
    nameInput.classList.remove('invalid');
    store.set('name', n);
    return n;
  }
  nameInput.addEventListener('input', () => { nameInput.classList.remove('invalid'); store.set('name', nameInput.value.trim()); });

  function setMode(m) {
    store.set('mode', m);
    $('#host-card').classList.toggle('active', m === 'host');
    $('#client-card').classList.toggle('active', m === 'client');
  }

  async function enter(url) {
    if (opening) return;
    const n = getName();
    if (!n) return;
    opening = true;
    stopWaiting();
    const r = await D.openApp(url, n);
    if (!r?.ok) { opening = false; showClientError('Link inválido.'); }
  }

  /* ---------- Modo Host ---------- */
  function paintServer(st) {
    const box = $('#srv-status'), txt = box.querySelector('span');
    box.className = 'status';
    const on = st.status === 'on';
    if (on) { box.classList.add('on'); txt.textContent = 'Servidor Online (Porta ' + st.port + ')'; }
    else if (st.status === 'starting') { box.classList.add('busy'); txt.textContent = 'Ligando o servidor…'; }
    else if (st.status === 'stopping') { box.classList.add('busy'); txt.textContent = 'Desligando…'; }
    else if (st.status === 'error') { box.classList.add('err'); txt.textContent = 'Não foi possível ligar'; }
    else txt.textContent = 'Servidor desligado';
    $('#srv-start').hidden = on;
    $('#srv-start').disabled = st.status === 'starting' || st.status === 'stopping';
    $('#srv-open').hidden = !on;
    $('#srv-stop').hidden = !on;
    const err = $('#srv-error');
    err.hidden = !(st.status === 'error' && st.error);
    if (!err.hidden) err.textContent = st.error;
    if (st.status !== 'error') $('#srv-join-existing').hidden = true;
  }

  async function startHost() {
    if (!getName()) return;
    setMode('host');
    stopWaiting();
    $('#srv-join-existing').hidden = true;
    const r = await D.startServer();
    if (r.ok) enter('http://localhost:' + r.port);              // entra direto na sala do próprio servidor
    else if (r.neronRunning) $('#srv-join-existing').hidden = false;
  }

  $('#srv-start').onclick = startHost;
  $('#srv-open').onclick = () => { setMode('host'); enter('http://localhost:' + defaults.port); };
  $('#srv-stop').onclick = () => D.stopServer();
  $('#srv-join-existing').onclick = () => { setMode('host'); enter('http://localhost:' + defaults.port); };
  $('#auto-host').onchange = (e) => store.set('autoHost', e.target.checked ? '1' : '');
  D.onServerStatus(paintServer);

  /* ---------- Modo Cliente ---------- */
  const urlInput = $('#url');
  function showClientError(msg) {
    const e = $('#client-error');
    e.hidden = !msg;
    e.textContent = msg || '';
  }
  function cleanUrl(raw) {
    let s = String(raw || '').trim();
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) s = (/^(localhost|127\.|\d+\.\d+\.\d+\.\d+)(:|\/|$)/i.test(s) ? 'http://' : 'https://') + s;
    try { const u = new URL(s); return /^https?:$/.test(u.protocol) ? u.origin : ''; } catch (e) { return ''; }
  }

  function stopWaiting() {
    clearTimeout(waitTimer);
    waitTimer = null;
    waitingFor = null;
    $('#waiting').hidden = true;
    $('#client-form').hidden = false;
  }

  async function tick() {
    if (!waitingFor) return;
    waitTries++;
    const target = waitingFor;
    const r = await D.probe(target);
    if (waitingFor !== target) return;                       // cancelado enquanto testava
    if (r.ok) return enter(target);
    const detail = $('#wait-detail');
    if (r.reason === 'not-neron') detail.textContent = 'Esse endereço respondeu, mas não parece ser um servidor NerOn. Confira o link. (tentativa ' + waitTries + ')';
    else if (r.reason === 'http') detail.textContent = 'O túnel respondeu (' + r.status + '), mas o servidor do host ainda não ligou. Tentando de novo… (tentativa ' + waitTries + ')';
    else detail.textContent = 'Tentando de novo a cada poucos segundos. Você entra sozinho assim que ele ligar. (tentativa ' + waitTries + ')';
    waitTimer = setTimeout(tick, defaults.retryMs || 3000);
  }

  function startWaiting(url) {
    const target = cleanUrl(url);
    if (!target) { urlInput.classList.add('invalid'); showClientError('Cole um link válido, ex.: https://algo.trycloudflare.com'); urlInput.focus(); return; }
    if (!getName()) return;
    urlInput.classList.remove('invalid');
    showClientError('');
    urlInput.value = target;
    store.set('url', target);
    setMode('client');
    stopWaiting();
    waitingFor = target;
    waitTries = 0;
    $('#waiting').hidden = false;
    $('#client-form').hidden = true;
    $('#wait-detail').textContent = 'Conectando em ' + target + '…';
    tick();
  }

  $('#client-form').onsubmit = (e) => { e.preventDefault(); startWaiting(urlInput.value); };
  $('#cancel-wait').onclick = () => { stopWaiting(); urlInput.focus(); };
  urlInput.addEventListener('input', () => { urlInput.classList.remove('invalid'); showClientError(''); });

  /* ---------- início ---------- */
  (async () => {
    try { defaults = { ...defaults, ...(await D.getDefaults()) }; } catch (e) {}
    $('#port').textContent = $('#port2').textContent = defaults.port;
    $('#ver').textContent = 'NerOn desktop v' + (defaults.version || '');
    nameInput.value = store.get('name') || defaults.name || '';
    urlInput.value = store.get('url') || defaults.defaultServerUrl || '';
    $('#auto-host').checked = store.get('autoHost') === '1';
    paintServer(defaults.server || { status: 'off', port: defaults.port });
    const mode = store.get('mode');
    if (mode) setMode(mode);

    const wait = params.get('wait');
    const stay = params.get('stay') === '1';
    const boot = params.get('boot') === '1';
    if (!nameInput.value) { nameInput.focus(); return; }

    if (wait) {                                                 // a sala caiu: espera e volta sozinho
      if (/^http:\/\/(localhost|127\.0\.0\.1)/.test(wait) && defaults.server?.status !== 'on') return;   // o próprio servidor foi desligado
      startWaiting(wait);
    } else if (!stay && boot) {
      if (mode === 'host' && store.get('autoHost') === '1') startHost();
      else if (mode !== 'host' && urlInput.value) startWaiting(urlInput.value);   // amigos: entra sozinho no último link
    }
  })();
})();
