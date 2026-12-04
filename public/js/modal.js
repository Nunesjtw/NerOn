/* arquivo: js/modal.js — Caixa de texto modal (substitui o prompt() nativo, que NÃO existe no Electron)
   e a faixa discreta de "Reconectando ao servidor…". */

/* askText({ title, label, placeholder, value, maxLength, okText, password }) → Promise<string|null> */
function askText(opts = {}) {
  return new Promise((resolve) => {
    $('#modal')?.remove();
    const wrap = document.createElement('div');
    wrap.id = 'modal';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    const box = document.createElement('form');
    box.className = 'modal-box';
    const h = document.createElement('h3'); h.textContent = opts.title || '';
    const lab = document.createElement('label');
    if (opts.label) { const s = document.createElement('span'); s.textContent = opts.label; lab.append(s); }
    const inp = document.createElement('input');
    inp.type = opts.password ? 'password' : 'text';
    inp.placeholder = opts.placeholder || '';
    inp.maxLength = opts.maxLength || 40;
    inp.value = opts.value || '';
    inp.autocomplete = 'off';
    lab.append(inp);
    const row = document.createElement('div'); row.className = 'modal-actions';
    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'modal-btn ghost'; cancel.textContent = 'Cancelar';
    const ok = document.createElement('button'); ok.type = 'submit'; ok.className = 'modal-btn'; ok.textContent = opts.okText || 'OK';
    if (opts.required) cancel.hidden = true;
    row.append(cancel, ok);
    box.append(h, lab, row);
    wrap.append(box);
    document.body.append(wrap);
    const prevFocus = document.activeElement;
    setTimeout(() => { inp.focus(); inp.select(); }, 0);

    const done = (v) => { wrap.remove(); try { prevFocus?.focus?.(); } catch (e) {} resolve(v); };
    box.onsubmit = (e) => {
      e.preventDefault();
      const v = inp.value.trim();
      if (!v && opts.required) { inp.focus(); return; }
      done(v || null);
    };
    cancel.onclick = () => done(null);
    wrap.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape' && !opts.required) done(null);
    });
    wrap.addEventListener('pointerdown', (e) => { if (e.target === wrap && !opts.required) done(null); });
  });
}

/* faixa "Reconectando ao servidor…" (não bloqueia nada; some sozinha ao voltar) */
let netbarT = null;
function setNetStatus(state) {
  let el = $('#netbar');
  if (!el) {
    el = document.createElement('div');
    el.id = 'netbar';
    el.setAttribute('role', 'status');
    el.hidden = true;
    document.body.append(el);
  }
  clearTimeout(netbarT);
  if (state === 'ok') {
    if (el.hidden) return;
    el.className = 'ok'; el.textContent = 'Conectado';
    netbarT = setTimeout(() => { el.hidden = true; }, 1500);
    return;
  }
  el.className = 'wait';
  el.innerHTML = '<i></i><span></span>';
  el.lastChild.textContent = state === 'first' ? 'Aguardando o servidor ficar online…' : 'Conexão perdida — reconectando ao servidor…';
  el.hidden = false;
}
