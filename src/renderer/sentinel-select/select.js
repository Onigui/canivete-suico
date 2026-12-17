'use strict';
// Sobreposição de um monitor: arrastar marca uma área; clicar sem arrastar escolhe a janela sob o mouse.
const api = window.canivete;
const q = new URLSearchParams(location.search);
const origin = { x: +q.get('x'), y: +q.get('y') }; // canto do monitor em coordenadas da tela
const pageMode = q.get('mode') === 'page'; // marcando dentro da página da Sentinela de página
const translateMode = q.get('mode') === 'translate'; // marcando a área para o Tradutor
const pickMode = q.get('mode') === 'pick'; // "pegar da tela" (Preenchedor e outras ferramentas)
const ch = translateMode ? 'translate' : pickMode ? 'pick' : 'sentinel'; // canais da ferramenta que pediu a marcação
if (pickMode) {
  const hint = document.getElementById('hint');
  hint.textContent = '';
  const b = document.createElement('b');
  b.textContent = 'Arraste';
  hint.append(b, ` sobre ${q.get('hint') || 'o texto que quer pegar'} • `);
  const b2 = document.createElement('b');
  b2.textContent = 'Esc';
  hint.append(b2, ' cancela');
}
if (translateMode) {
  document.getElementById('hint').innerHTML = '<b>Arraste</b> sobre o texto que quer traduzir • ou <b>clique numa janela</b> para traduzir ela inteira • <b>Esc</b> cancela';
}
if (pageMode) {
  document.getElementById('hint').innerHTML = '<b>Arraste</b> sobre a parte da página que a Sentinela vai vigiar • <b>Esc</b> volta para a página';
}
const sel = document.getElementById('sel');
const winBox = document.getElementById('win');
let start = null;
let hovered = null;
let lastAsk = 0;

function place(el, r) {
  el.style.display = 'block';
  el.style.left = r.x + 'px';
  el.style.top = r.y + 'px';
  el.style.width = r.width + 'px';
  el.style.height = r.height + 'px';
}

function rectFrom(a, b) {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
}

async function highlightWindow(e) {
  if (pageMode) return;
  const now = Date.now();
  if (now - lastAsk < 60) return;
  lastAsk = now;
  const r = await api.invoke(ch + ':window-at', origin.x + e.clientX, origin.y + e.clientY);
  if (start) return;
  hovered = r;
  if (!r) {
    winBox.style.display = 'none';
    return;
  }
  place(winBox, { x: r.x - origin.x, y: r.y - origin.y, width: r.width, height: r.height });
  document.getElementById('winLabel').textContent = translateMode ? `Clique para traduzir: ${r.label}` : `Clique para vigiar: ${r.label}`;
}

document.addEventListener('mousedown', (e) => {
  if (e.button === 2) return api.invoke(ch + ':cancel-select');
  if (e.button !== 0) return;
  start = { x: e.clientX, y: e.clientY };
});

document.addEventListener('mousemove', (e) => {
  if (!start) return highlightWindow(e);
  const r = rectFrom(start, { x: e.clientX, y: e.clientY });
  if (r.width < 4 && r.height < 4) return;
  winBox.style.display = 'none';
  place(sel, r);
  document.getElementById('selLabel').textContent = `${Math.round(r.width)} × ${Math.round(r.height)}`;
});

document.addEventListener('mouseup', (e) => {
  if (e.button !== 0 || !start) return;
  const r = rectFrom(start, { x: e.clientX, y: e.clientY });
  start = null;
  if (r.width >= 12 && r.height >= 12) {
    api.invoke(ch + ':selected', { x: origin.x + r.x, y: origin.y + r.y, width: r.width, height: r.height });
  } else if (hovered) {
    api.invoke(ch + ':selected', hovered);
  } else {
    sel.style.display = 'none';
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') api.invoke(ch + ':cancel-select');
});
document.addEventListener('contextmenu', (e) => e.preventDefault());
