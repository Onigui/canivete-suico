'use strict';
// Calculadora de rascunho: cada linha do texto vira uma conta; o resultado aparece alinhado à direita.
const api = window.canivete;
const $ = (x) => document.getElementById(x);
const editor = $('editor');
const results = $('results');

let st = null;
let lastResults = [];
let saveTimer = null;

const sheet = () => st && st.sheets.find((s) => s.id === st.current);
const lineHeight = () => Math.round((st ? st.settings.fontSize : 15) * 1.6);

/* ---------- calcular e mostrar ---------- */

function recalc() {
  if (!st) return;
  const lines = editor.value.split('\n');
  const opts = { decimals: st.settings.decimals === 2 ? 2 : undefined };
  lastResults = CalcEngine.evaluateSheet(lines, opts);
  const frag = document.createDocumentFragment();
  lastResults.forEach((r, i) => {
    const d = document.createElement('div');
    d.className = 'r' + (r.name ? ' var' : '') + (r.usedBlock ? ' total' : '');
    d.textContent = r.text; // sempre texto puro
    d.dataset.i = i;
    if (r.text) d.title = 'Clique para copiar';
    frag.appendChild(d);
  });
  results.replaceChildren(frag);
  requestAnimationFrame(syncScroll); // depois do desenho (a coluna já tem a altura nova)
  const sum = CalcEngine.sheetSum(lastResults);
  $('sum').innerHTML = '';
  if (sum && sum.count > 1) {
    const b = document.createElement('b');
    b.textContent = sum.text;
    $('sum').append('Soma das linhas: ', b);
    $('sum').title = 'Clique para copiar';
  }
}

function syncScroll() {
  results.scrollTop = editor.scrollTop;
}

function toast(text) {
  $('toast').textContent = text;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => ($('toast').textContent = ''), 1400);
}

/* ---------- aplicar estado ---------- */

function applySettings() {
  const s = st.settings;
  document.body.className = s.theme;
  document.documentElement.style.setProperty('--fs', s.fontSize + 'px');
  document.documentElement.style.setProperty('--lh', lineHeight() + 'px');
  $('fontSize').value = s.fontSize;
  $('fsVal').textContent = s.fontSize;
  $('opacity').value = s.opacity;
  for (const b of $('theme').children) b.classList.toggle('on', b.dataset.v === s.theme);
  for (const b of $('decimals').children) b.classList.toggle('on', String(b.dataset.v) === String(s.decimals));
}

function render(fromServer) {
  if (!st) return;
  applySettings();
  const sel = $('sheet');
  sel.replaceChildren(
    ...st.sheets.map((s) => {
      const o = document.createElement('option');
      o.value = s.id;
      o.textContent = s.name;
      return o;
    })
  );
  sel.value = st.current;
  const sh = sheet();
  if (fromServer && sh && editor.dataset.sheet !== sh.id) {
    editor.value = sh.text;
    editor.dataset.sheet = sh.id;
    editor.scrollTop = 0;
  }
  if (document.activeElement !== $('sheetName') && sh) $('sheetName').value = sh.name;
  recalc();
}

/* ---------- eventos ---------- */

editor.addEventListener('input', () => {
  recalc();
  clearTimeout(saveTimer);
  const id = editor.dataset.sheet;
  saveTimer = setTimeout(() => api.invoke('calc:set-text', id, editor.value), 300);
});
editor.addEventListener('scroll', syncScroll);
editor.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') {
    e.preventDefault();
    document.execCommand('insertText', false, '    ');
  }
});

results.addEventListener('click', (e) => {
  const d = e.target.closest('.r');
  if (!d || !d.textContent) return;
  api.invoke('calc:copy', d.textContent);
  d.classList.add('copied');
  setTimeout(() => d.classList.remove('copied'), 500);
  toast('copiado!');
});
// rolar com a roda do mouse sobre os resultados rola o texto junto
results.addEventListener('wheel', (e) => {
  editor.scrollTop += e.deltaY;
  e.preventDefault();
}, { passive: false });
$('sum').addEventListener('click', () => {
  const b = $('sum').querySelector('b');
  if (!b) return;
  api.invoke('calc:copy', b.textContent);
  toast('copiado!');
});

$('sheet').onchange = async () => {
  await flushText();
  st = await api.invoke('calc:select', $('sheet').value);
  render(true);
};
$('add').onclick = async () => {
  await flushText();
  st = await api.invoke('calc:new-sheet');
  render(true);
  editor.focus();
};
$('gear').onclick = () => ($('panel').hidden = !$('panel').hidden);
$('panelClose').onclick = () => ($('panel').hidden = true);
$('close').onclick = async () => {
  await flushText();
  api.invoke('calc:close');
};

let renameTimer = null;
$('sheetName').oninput = () => {
  clearTimeout(renameTimer);
  renameTimer = setTimeout(async () => {
    st = await api.invoke('calc:rename', st.current, $('sheetName').value);
    render(false);
  }, 300);
};
for (const b of $('theme').children) b.onclick = async () => {
  st = await api.invoke('calc:settings', { theme: b.dataset.v });
  render(false);
};
for (const b of $('decimals').children) b.onclick = async () => {
  st = await api.invoke('calc:settings', { decimals: b.dataset.v === '2' ? 2 : 'auto' });
  render(false);
};
$('fontSize').oninput = async () => {
  st = await api.invoke('calc:settings', { fontSize: +$('fontSize').value });
  render(false);
};
$('opacity').oninput = async () => {
  st = await api.invoke('calc:settings', { opacity: +$('opacity').value });
  render(false);
};
$('example').onclick = async () => {
  await flushText();
  st = await api.invoke('calc:new-sheet');
  const ex = await api.invoke('calc:example');
  editor.dataset.sheet = st.current;
  editor.value = ex;
  await api.invoke('calc:set-text', st.current, ex);
  await api.invoke('calc:rename', st.current, 'Exemplos');
  st = await api.invoke('calc:select', st.current);
  render(true);
  $('panel').hidden = true;
};

let delTimer = null;
$('delSheet').onclick = async () => {
  const b = $('delSheet');
  if (!b.classList.contains('confirm')) {
    b.classList.add('confirm');
    b.textContent = st.sheets.length > 1 ? 'Clique de novo para excluir a folha' : 'Clique de novo para apagar o texto';
    delTimer = setTimeout(() => {
      b.classList.remove('confirm');
      b.textContent = 'Excluir esta folha';
    }, 3000);
    return;
  }
  clearTimeout(delTimer);
  b.classList.remove('confirm');
  b.textContent = 'Excluir esta folha';
  editor.dataset.sheet = '';
  st = await api.invoke('calc:delete-sheet', st.current);
  render(true);
  $('panel').hidden = true;
};

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('panel').hidden) $('panel').hidden = true;
});

async function flushText() {
  clearTimeout(saveTimer);
  if (editor.dataset.sheet) await api.invoke('calc:set-text', editor.dataset.sheet, editor.value);
}

api.on('calc:state', (s) => {
  st = s;
  render(true);
});
api.invoke('calc:get').then((s) => {
  st = s;
  render(true);
  editor.focus();
  editor.setSelectionRange(0, 0); // começa do topo da folha
  editor.scrollTop = 0;
  syncScroll();
});
