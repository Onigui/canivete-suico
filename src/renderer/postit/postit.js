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
  if (document.activeElement !== text) {
    const html = RichText.sanitize(note.html != null ? note.html : RichText.fromPlain(note.text));
    if (text.innerHTML !== html) text.innerHTML = html;
  }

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
function content() {
  // "texto puro" serve para a busca e a prévia na Central; o HTML guarda a formatação
  if (text.innerHTML === '<br>') text.innerHTML = '';
  return { html: RichText.sanitize(text.innerHTML), text: text.innerText.replace(/\n$/, '') };
}
function saveNow() {
  clearTimeout(saveTimer);
  return api.invoke('postit:set-text', id, content());
}
text.addEventListener('input', () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 350);
});
text.addEventListener('blur', saveNow);
// colar sempre como texto puro (sem trazer estilos/imagens de sites)
text.addEventListener('paste', (e) => {
  e.preventDefault();
  const t = (e.clipboardData || window.clipboardData).getData('text/plain');
  document.execCommand('insertText', false, t);
});

/* ---------- formatação (clique direito ou atalhos) ---------- */
function format(cmd, arg) {
  text.focus();
  switch (cmd) {
    case 'bold':
    case 'italic':
    case 'underline':
    case 'strikeThrough':
      document.execCommand(cmd);
      break;
    case 'highlight': {
      // cor escolhida no menu; pelo atalho, a última usada (ou uma que contraste com a nota)
      const color = arg || note.highlightAuto || '#8ef06b';
      document.execCommand('styleWithCSS', false, true);
      if (!arg) {
        // atalho repetido na mesma cor = tira o marca-texto
        const cur = String(document.queryCommandValue('backColor') || '').replace(/\s/g, '');
        const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
        if (cur === `rgb(${r},${g},${b})`) {
          document.execCommand('hiliteColor', false, 'transparent');
          document.execCommand('styleWithCSS', false, false);
          break;
        }
      }
      document.execCommand('hiliteColor', false, color);
      document.execCommand('styleWithCSS', false, false);
      if (arg) api.invoke('postit:update', id, { lastHighlight: arg });
      break;
    }
    case 'unhighlight':
      document.execCommand('styleWithCSS', false, true);
      document.execCommand('hiliteColor', false, 'transparent');
      document.execCommand('styleWithCSS', false, false);
      break;
    case 'list':
      document.execCommand('insertUnorderedList');
      break;
    case 'clear':
      document.execCommand('removeFormat');
      document.execCommand('hiliteColor', false, 'transparent');
      break;
  }
  saveNow();
}
api.on('postit:format', format);
text.addEventListener('keydown', (e) => {
  if (!e.ctrlKey || !e.shiftKey) return;
  const k = e.key.toLowerCase();
  const map = { h: 'highlight', x: 'strikeThrough', l: 'list' };
  if (map[k]) {
    e.preventDefault();
    format(map[k]);
  }
});

$('add').addEventListener('click', () => api.invoke('postit:new', id));
$('gear').addEventListener('click', () => api.invoke('postit:open-settings', id));
$('close').addEventListener('click', () => {
  saveNow().then(() => api.invoke('postit:hide', id));
});
$('central').addEventListener('click', () => api.invoke('postit:open-central'));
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
