'use strict';
// Barrinha da gravação: não aparece nos prints (proteção de conteúdo do Windows).
const api = window.canivete;
const $ = (x) => document.getElementById(x);
let st = { status: 'countdown', count: 0, elapsed: 0 };
let countdownLeft = 3;

function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function render() {
  const pill = $('pill');
  pill.className = st.error ? 'error' : st.status;
  $('icoPause').hidden = st.status === 'paused';
  $('icoPlay').hidden = st.status !== 'paused';
  $('pause').title = st.status === 'paused' ? 'Continuar (Ctrl+Alt+G)' : 'Pausar (Ctrl+Alt+G)';
  const n = st.count || 0;
  const passos = `${n} ${n === 1 ? 'passo' : 'passos'}`;
  if (st.status === 'countdown') {
    $('status').textContent = `Começa em ${countdownLeft}…`;
    $('sub').textContent = 'Clique normalmente; cada clique vira um passo';
  } else if (st.status === 'paused') {
    $('status').textContent = `Pausado · ${passos}`;
    $('sub').textContent = 'Nada é gravado enquanto estiver pausado';
  } else {
    $('status').textContent = `Gravando · ${passos} · ${clock(st.elapsed)}`;
    $('sub').textContent = st.error || st.last || 'Clique normalmente; cada clique vira um passo';
  }
}

api.on('steps:rec', (s) => {
  if (s.status === 'idle') return;
  st = { ...st, ...s, receivedAt: Date.now() };
  render();
});

// relógio andando entre um evento e outro
setInterval(() => {
  if (st.status === 'countdown') countdownLeft = Math.max(1, countdownLeft - 1);
  if (st.status === 'recording' && st.receivedAt) st.elapsed += Date.now() - st.receivedAt, (st.receivedAt = Date.now());
  render();
}, 1000);

$('snap').onclick = () => api.invoke('steps:bar', 'snap');
$('pause').onclick = () => api.invoke('steps:bar', st.status === 'paused' ? 'resume' : 'pause');
$('finish').onclick = () => {
  $('finish').disabled = true;
  $('finish').textContent = 'Salvando…';
  api.invoke('steps:bar', 'finish');
};
let discardTimer = null;
$('discard').onclick = () => {
  const b = $('discard');
  if (!b.classList.contains('confirm')) {
    b.classList.add('confirm');
    b.textContent = 'Descartar?';
    discardTimer = setTimeout(() => {
      b.classList.remove('confirm');
      b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    }, 3000);
    return;
  }
  clearTimeout(discardTimer);
  api.invoke('steps:bar', 'discard');
};
render();
