'use strict';
const api = window.canivete;
const id = new URLSearchParams(location.search).get('id');
const $ = (x) => document.getElementById(x);
const noteEl = $('note');
const text = $('text');

let note = null;

function inkFor(hex) {
  const n = parseInt(hex.slice(1), 16);
  const lum = 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return lum > 140 ? '#2a2a2a' : '#f4f4f4';
}

function render() {
  if (!note) return;
  noteEl.style.background = note.color;
  noteEl.style.setProperty('--ink', inkFor(note.color));
  document.body.style.opacity = note.opacity;
  text.style.fontFamily = `'${note.font}', 'Segoe UI', sans-serif`;
  text.style.fontSize = note.fontSize + 'px';
  if (document.activeElement !== text && text.value !== note.text) text.value = note.text;

  $('pin').classList.toggle('on', !!note.pin);
  $('pin').title = note.pin ? `Fixada em ${note.pinLabel} (clique para desafixar)` : 'Fixar num programa, janela, site ou arquivo';
  $('pinBadge').hidden = !note.pin;
  $('pinBadge').textContent = note.pin ? `📌 ${note.pinLabel}` : '';

  $('alarmBadge').hidden = !note.schedule;
  if (note.schedule) {
    const rep = { daily: 'todo dia', weekdays: 'dias úteis', once: '' }[note.schedule.repeat];
    $('alarmBadge').textContent = `⏰ ${note.schedule.time}${rep ? ' · ' + rep : ''}`;
  }

  $('picking').hidden = !note.picking;
}

let saveTimer = null;
text.addEventListener('input', () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => api.invoke('postit:set-text', id, text.value), 350);
});
text.addEventListener('blur', () => {
  clearTimeout(saveTimer);
  api.invoke('postit:set-text', id, text.value);
});

$('add').addEventListener('click', () => api.invoke('postit:new', id));
$('gear').addEventListener('click', () => api.invoke('postit:open-settings', id));
$('close').addEventListener('click', () => {
  clearTimeout(saveTimer);
  api.invoke('postit:set-text', id, text.value).then(() => api.invoke('postit:hide', id));
});
$('pin').addEventListener('click', () => {
  if (note && note.pin) api.invoke('postit:unpin', id);
  else api.invoke('postit:start-pick', id);
});
$('cancelPick').addEventListener('click', () => api.invoke('postit:cancel-pick', id));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && note && note.picking) api.invoke('postit:cancel-pick', id);
});

// alça de tamanho: o processo principal acompanha o cursor (funciona fora da janela também)
const grip = $('grip');
grip.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  grip.setPointerCapture(e.pointerId);
  api.invoke('postit:resize-start', id);
});
const endResize = () => api.invoke('postit:resize-end');
grip.addEventListener('pointerup', endResize);
grip.addEventListener('lostpointercapture', endResize);

api.on('postit:state', (n) => {
  if (n.id !== id) return;
  note = n;
  render();
});
api.on('postit:flash', () => {
  noteEl.classList.remove('flash');
  void noteEl.offsetWidth;
  noteEl.classList.add('flash');
});

api.invoke('postit:get', id).then((n) => {
  note = n;
  render();
  if (!n.text) text.focus();
  CaniveteTip.show(
    'postit',
    '<b>📌</b> gruda numa janela • <b>↘</b> muda o tamanho • <b>✕</b> guarda'
  );
});
