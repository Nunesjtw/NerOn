/* electron/picker.js — Seletor de tela/janela + escolha do som.
   Som: "só o jogo/app" (sem eco: o Discord e a call não vão junto), "PC inteiro" (pode dar eco) ou "sem som". */
(async () => {
  const $ = (s) => document.querySelector(s);
  const data = await window.picker.data();
  const windows = data.sources.filter((s) => s.type === 'window');
  let tab = 'screen', chosen = null, audioTouched = false;
  if (!data.sources.some((s) => s.type === 'screen')) tab = 'window';

  const nice = (s) => (s.type === 'screen' && /^(entire screen|screen \d+)$/i.test(s.name) ? s.name.replace(/entire screen/i, 'Tela inteira').replace(/^screen/i, 'Tela') : s.name);
  const short = (t) => (t.length > 46 ? t.slice(0, 44) + '…' : t);

  /* ---------- seletor de som ---------- */
  const sel = $('#audio'), tip = $('#audio-tip');
  $('#audio-wrap').hidden = !data.audioRequested;
  function buildAudio() {
    sel.innerHTML = '';
    const add = (value, label) => { const o = document.createElement('option'); o.value = value; o.textContent = label; sel.append(o); };
    add('none', 'Sem som');
    if (data.appAudio) audioApps().forEach((w) => add('app:' + w.id, short(w.name)));
    add('system', 'Todo o som do PC (pode dar eco)');
  }
  /* janelas que não tocam som (pastas do Explorador e o próprio NerOn) não entram na lista */
  const audioApps = () => windows.filter((w) => !/ [–-] (explorador de arquivos|file explorer)$/i.test(w.name) && !/^neron( |$)/i.test(w.name));
  let dd = null;
  function paintTip() {
    if (dd) dd.sync();
    const v = sel.value;
    tip.className = v === 'system' ? 'warn' : '';
    tip.textContent = v === 'system'
      ? 'Vai junto o som do Discord e da própria call: quem fala pode se ouvir de volta.'
      : v.startsWith('app:') ? 'Só o som desse programa vai para a call. Discord e vozes ficam de fora.'
      : data.appAudio ? 'Dica: para mandar o som do jogo sem eco, escolha o jogo em "Só o som de um programa".' : '';
  }
  /* ao escolher uma janela, o som padrão passa a ser o som dela; ao escolher uma tela, o último usado */
  function autoAudio() {
    if (!data.audioRequested || audioTouched) return paintTip();
    const src = data.sources.find((s) => s.id === chosen);
    if (src?.type === 'window' && data.appAudio) sel.value = 'app:' + src.id;
    else if (src?.type === 'screen') sel.value = data.audioScreen || 'none';
    paintTip();
  }
  sel.onchange = () => { audioTouched = true; paintTip(); };


  buildAudio();
  sel.value = data.audioScreen || 'none';

  /* ---------- menu de som com a cara do NerOn (substitui a lista nativa azul do Windows) ---------- */
  dd = (() => {
    const wrap = document.createElement('div'); wrap.className = 'dd';
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'dd-btn';
    btn.setAttribute('aria-haspopup', 'listbox'); btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-label', 'Som da transmissão');
    const list = document.createElement('div'); list.className = 'dd-list'; list.setAttribute('role', 'listbox'); list.hidden = true;
    wrap.append(btn, list);
    sel.hidden = true; sel.after(wrap);
    const CHEV = '<svg class="chev" width="14" height="14" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M213.66,101.66l-80,80a8,8,0,0,1-11.32,0l-80-80A8,8,0,0,1,53.66,90.34L128,164.69l74.34-74.35a8,8,0,0,1,11.32,11.32Z"/></svg>';
    const ICO = {
      none: '<path d="M155.51,24.81a8,8,0,0,0-8.42.88L77.25,80H32A16,16,0,0,0,16,96v64a16,16,0,0,0,16,16H77.25l69.84,54.31A8,8,0,0,0,160,224V32A8,8,0,0,0,155.51,24.81ZM32,96H72v64H32ZM144,207.64,88,164.09V91.91l56-43.55Zm101.66-61.3a8,8,0,0,1-11.32,11.32L216,139.31l-18.34,18.35a8,8,0,0,1-11.32-11.32L204.69,128l-18.35-18.34a8,8,0,0,1,11.32-11.32L216,116.69l18.34-18.35a8,8,0,0,1,11.32,11.32L227.31,128Z"/>',
      system: '<path d="M208,40H48A24,24,0,0,0,24,64V176a24,24,0,0,0,24,24H208a24,24,0,0,0,24-24V64A24,24,0,0,0,208,40Zm8,136a8,8,0,0,1-8,8H48a8,8,0,0,1-8-8V64a8,8,0,0,1,8-8H208a8,8,0,0,1,8,8Zm-48,48a8,8,0,0,1-8,8H96a8,8,0,0,1,0-16h64A8,8,0,0,1,168,224Z"/>',
    };
    const ico = (k) => '<svg class="ic" width="18" height="18" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true">' + ICO[k] + '</svg>';
    let items = [], active = -1;
    const iconFor = (v) => {
      if (v === 'none' || v === 'system') return ico(v);
      const w = windows.find((x) => 'app:' + x.id === v);
      return w?.icon ? '<img class="ic" src="' + w.icon + '" alt="">' : ico('system');
    };
    const labelFor = (o) => (o.value === 'none' ? 'Sem som' : o.value === 'system' ? 'Todo o som do PC' : o.textContent);
    function build() {
      list.innerHTML = ''; items = [];
      const opts = [...sel.options];
      const apps = opts.filter((o) => o.value.startsWith('app:'));
      const add = (o, note) => {
        const it = document.createElement('div'); it.className = 'dd-opt'; it.setAttribute('role', 'option'); it.dataset.v = o.value;
        it.innerHTML = iconFor(o.value) + '<span class="t"></span>' + (note ? '<em></em>' : '');
        it.querySelector('.t').textContent = labelFor(o);
        if (note) it.querySelector('em').textContent = note;
        it.onclick = () => { choose(o.value); close(); btn.focus(); };
        it.onmousemove = () => setActive(items.indexOf(it));
        list.append(it); items.push(it);
      };
      const head = (t) => { const h = document.createElement('div'); h.className = 'dd-head'; h.textContent = t; list.append(h); };
      add(opts.find((o) => o.value === 'none'));
      if (apps.length) { head('Só o som de um programa (sem eco)'); apps.forEach((o) => add(o)); }
      head('Tudo');
      add(opts.find((o) => o.value === 'system'), 'pode dar eco');
    }
    function sync() {
      const o = [...sel.options].find((x) => x.value === sel.value) || sel.options[0];
      btn.innerHTML = iconFor(o.value) + '<span class="t"></span>' + CHEV;
      btn.querySelector('.t').textContent = labelFor(o);
      items.forEach((it) => it.setAttribute('aria-selected', String(it.dataset.v === sel.value)));
    }
    function setActive(i) { active = i; items.forEach((it, k) => it.classList.toggle('active', k === i)); items[i]?.scrollIntoView({ block: 'nearest' }); }
    function choose(v) { if (sel.value !== v) { sel.value = v; sel.onchange(); } sync(); }
    function open() { list.hidden = false; btn.setAttribute('aria-expanded', 'true'); setActive(Math.max(0, items.findIndex((it) => it.dataset.v === sel.value))); }
    function close() { list.hidden = true; btn.setAttribute('aria-expanded', 'false'); }
    btn.onclick = () => (list.hidden ? open() : close());
    btn.onkeydown = (e) => {
      if (['ArrowDown', 'ArrowUp'].includes(e.key)) { e.preventDefault(); if (list.hidden) return open(); setActive((active + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length); }
      else if ((e.key === 'Enter' || e.key === ' ') && !list.hidden) { e.preventDefault(); e.stopPropagation(); if (items[active]) choose(items[active].dataset.v); close(); }
      else if (e.key === 'Escape' && !list.hidden) { e.stopPropagation(); close(); }
    };
    document.addEventListener('pointerdown', (e) => { if (!wrap.contains(e.target)) close(); });
    build(); sync();
    return { sync, isOpen: () => !list.hidden, btn };
  })();
  paintTip();

  /* ---------- miniaturas ---------- */
  function render() {
    document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.t === tab)));
    const grid = $('#grid');
    grid.innerHTML = '';
    const list = data.sources.filter((s) => s.type === tab);
    if (!list.length) { const p = document.createElement('p'); p.className = 'empty'; p.textContent = 'Nada para mostrar aqui.'; grid.append(p); }
    list.forEach((s) => {
      const b = document.createElement('button');
      b.className = 'src'; b.type = 'button';
      b.setAttribute('role', 'option');
      b.setAttribute('aria-selected', String(chosen === s.id));
      const th = document.createElement('div'); th.className = 'th';
      if (s.thumb) th.style.backgroundImage = 'url("' + s.thumb + '")';
      const nm = document.createElement('div'); nm.className = 'nm';
      if (s.icon) { const i = document.createElement('img'); i.src = s.icon; i.alt = ''; nm.append(i); }
      const t = document.createElement('span'); t.textContent = nice(s);
      nm.append(t);
      b.append(th, nm);
      b.onclick = () => { chosen = s.id; $('#go').disabled = false; autoAudio(); render(); };
      b.ondblclick = () => { chosen = s.id; autoAudio(); go(); };
      grid.append(b);
    });
  }
  function go() {
    if (!chosen) return;
    const v = data.audioRequested ? sel.value : 'none';
    const audio = v.startsWith('app:') ? 'app' : v;
    window.picker.choose(chosen, audio, v.startsWith('app:') ? v.slice(4) : null);
  }
  document.querySelectorAll('.tabs button').forEach((b) => (b.onclick = () => { tab = b.dataset.t; render(); }));
  $('#go').onclick = go;
  $('#cancel').onclick = () => window.picker.cancel();
  addEventListener('keydown', (e) => {
    if (dd.isOpen()) return;
    if (e.key === 'Escape') window.picker.cancel();
    else if (e.key === 'Enter' && chosen && document.activeElement !== dd.btn) go();
  });
  /* uma tela só: já vem selecionada */
  const screens = data.sources.filter((s) => s.type === 'screen');
  if (screens.length === 1) { chosen = screens[0].id; $('#go').disabled = false; autoAudio(); }
  render();
})();
