'use strict';
// Janela do resultado: a tradução desenhada por cima do texto original, no mesmo lugar.
const api = window.canivete;
const id = new URLSearchParams(location.search).get('id');
const $ = (x) => document.getElementById(x);
const TAG_H = 28;
let st = null;
let showingOriginal = false;
let tip = ''; // dica de primeiro uso (na etiqueta, sem cobrir a tradução)

function statusHtml() {
  switch (st.phase) {
    case 'reading':
      return 'lendo o texto…';
    case 'translating':
      return 'traduzindo…';
    case 'done':
      return tip || `<b>${esc(st.fromName || 'Original')}</b> → <b>${esc(st.toName)}</b>`;
    default:
      return esc(st.message || '');
  }
}

function esc(t) {
  return String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

/**
 * Faz a tradução caber no lugar do original mantendo a letra do tamanho do original:
 * 1) frase de uma linha: deixa o bloco crescer para o lado (o português costuma ser mais comprido);
 * 2) se ainda não couber, diminui a letra até 70%;
 * 3) por último, deixa o bloco crescer para baixo.
 */
function fit(el, b, areaW, typical) {
  // altura da linha lida ≈ 85% do tamanho da letra; blocos com linhas parecidas usam o mesmo tamanho
  const lh = typical && Math.abs(b.lineHeight - typical) / typical < 0.3 ? typical : b.lineHeight || 14;
  const base = Math.max(9, Math.min(34, lh * 1.12));
  el.style.fontSize = base + 'px';
  const left = parseFloat(el.style.left) || 0;
  const maxW = Math.max(parseFloat(el.style.width) || 0, areaW - left);
  if ((b.lineCount || 1) === 1) {
    el.style.whiteSpace = 'nowrap';
    el.style.width = 'auto';
    el.style.maxWidth = maxW + 'px';
    if (el.scrollWidth <= maxW + 1) return;
    el.style.whiteSpace = 'pre-wrap';
    el.style.width = maxW + 'px';
  }
  let size = base;
  const min = Math.max(9, base * 0.7);
  while (size > min && (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)) {
    size -= 0.5;
    el.style.fontSize = size + 'px';
  }
  if (el.scrollHeight > el.clientHeight + 1) el.classList.add('grow');
}

function render() {
  if (!st) return;
  const r = st.region;
  document.body.className = `tag-${st.tagPos}${st.phase === 'reading' || st.phase === 'translating' ? ' busy' : ''}${showingOriginal ? ' original' : ''}`;
  const area = $('area');
  area.style.width = r.width + 'px';
  area.style.height = r.height + 'px';
  if (st.tagPos === 'below') {
    area.style.top = '0px';
    $('tag').style.top = r.height + 'px';
  } else {
    area.style.top = TAG_H + 'px';
    $('tag').style.top = '0px';
  }
  $('status').innerHTML = statusHtml();
  const done = st.phase === 'done';
  $('orig').hidden = !done;
  $('copy').hidden = !done;
  $('orig').classList.toggle('on', showingOriginal);

  area.replaceChildren();
  if (!done) return;
  if (st.settings.style === 'card') {
    const card = document.createElement('div');
    card.className = 'card';
    for (const b of st.blocks) {
      const p = document.createElement('p');
      p.textContent = b.text;
      card.appendChild(p);
    }
    area.appendChild(card);
    return;
  }
  const hs = st.blocks.map((b) => b.lineHeight).sort((a, b) => a - b);
  const typical = hs[Math.floor(hs.length / 2)];
  for (const b of st.blocks) {
    const el = document.createElement('div');
    el.className = 'block';
    // um pouco maior que o texto original, para cobrir bem
    el.style.left = Math.max(0, b.x - 3) + 'px';
    el.style.top = Math.max(0, b.y - 2) + 'px';
    el.style.width = b.w + 6 + 'px';
    el.style.height = b.h + 4 + 'px';
    el.style.background = b.bg;
    el.style.color = b.fg;
    el.textContent = b.text; // sempre texto puro
    el.title = b.original;
    area.appendChild(el);
    fit(el, b, r.width, typical);
  }
}

$('orig').onclick = () => {
  showingOriginal = !showingOriginal;
  render();
};
$('copy').onclick = async () => {
  await api.invoke('translate:copy', id);
  const b = $('copy');
  b.textContent = 'Copiado!';
  setTimeout(() => (b.textContent = 'Copiar'), 1200);
};
$('again').onclick = () => {
  showingOriginal = false;
  api.invoke('translate:again', id);
};
$('gear').onclick = () => api.invoke('translate:open-settings');
$('close').onclick = () => api.invoke('translate:close', id);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') api.invoke('translate:close', id);
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && !String(getSelection())) {
    e.preventDefault();
    $('copy').click();
  }
});

let tipChecked = false;
api.on('translate:state', (s) => {
  if (s.id !== id) return;
  st = s;
  render();
  if (s.phase === 'done' && !tipChecked) {
    tipChecked = true;
    api.invoke('tips:should-show', 'translator').then((yes) => {
      if (!yes) return;
      tip = 'dica: <b>Ctrl+Alt+T</b> traduz de qualquer lugar';
      render();
      setTimeout(() => {
        tip = '';
        render();
        api.invoke('tips:dismiss', 'translator');
      }, 8000);
    });
  }
});
api.invoke('translate:hello', id);
