'use strict';
const api = window.canivete;
const id = new URLSearchParams(location.search).get('id');
const $ = (x) => document.getElementById(x);

const normalizeAddr = (a) =>
  String(a || '').trim().toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/^www\./, '').replace(/#.*$/, '').replace(/\/+$/, '');
const P_app = (n) => String(n.pinLabel || '').split(/[·:]/)[0].trim();
const COLORS = ['#fff59d', '#ffcc80', '#f8bbd0', '#d1c4e9', '#b3e5fc', '#c5e1a5', '#ffffff', '#37474f'];
let note = null;

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function fmtDate(iso) {
  const d = new Date(iso);
  return d.toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function render() {
  if (!note) return;
  // cores
  const sw = $('swatches');
  sw.innerHTML = '';
  for (const c of COLORS) {
    const b = document.createElement('button');
    b.style.background = c;
    b.title = c;
    b.classList.toggle('on', c.toLowerCase() === note.color.toLowerCase());
    b.onclick = () => update({ color: c });
    sw.appendChild(b);
  }
  const custom = document.createElement('input');
  custom.type = 'color';
  custom.value = note.color;
  custom.title = 'Outra cor';
  custom.onchange = () => update({ color: custom.value });
  sw.appendChild(custom);

  $('font').value = note.font;
  $('fontSize').value = note.fontSize;
  $('fontSizeVal').textContent = note.fontSize;
  $('opacity').value = note.opacity;
  if (document.activeElement !== $('width')) $('width').value = note.width;
  if (document.activeElement !== $('height')) $('height').value = note.height;

  // fixar
  $('pinOff').hidden = !!note.pin;
  $('pinOn').hidden = !note.pin;
  $('pickingMsg').hidden = !note.picking;
  $('pick').textContent = note.picking ? 'Esperando você clicar numa janela… (cancelar)' : '📌 Escolher a janela…';
  if (note.pin) {
    const folder = note.pin.kind === 'folder';
    const browser = note.pin.kind === 'browser';
    $('pinStatus').textContent = `Fixada em ${note.pinLabel}.`;
    $('modeProgram').textContent = folder ? 'Em qualquer pasta (Explorador de Arquivos)' : `Em qualquer janela do ${P_app(note)}`;
    for (const r of document.querySelectorAll('input[name=pinMode]')) r.checked = r.value === note.pin.mode;
    if (document.activeElement !== $('pinMatch')) $('pinMatch').value = note.pin.match || '';
    $('pinMatch').disabled = note.pin.mode !== 'title';
    $('sampleTitle').textContent = note.pin.sampleTitle ? `Nome capturado: ${note.pin.sampleTitle}` : '';
    // terceira opção: só para navegadores (endereço da aba) e pastas (caminho)
    $('addressBlock').hidden = !browser && !folder;
    $('addressLabel').textContent = folder ? 'Pelo caminho da pasta:' : 'Pelo endereço da aba:';
    $('pinAddress').placeholder = folder ? 'ex.: C:\\Users\\Você\\Documentos' : 'ex.: youtube.com';
    if (document.activeElement !== $('pinAddress')) $('pinAddress').value = note.pin.address || '';
    $('pinAddress').disabled = note.pin.mode !== 'address';
    $('addressHint').innerHTML = folder
      ? 'Aparece só nesta pasta (também quando ela estiver numa aba).'
      : 'Só o site (<b>youtube.com</b>) = qualquer página dele. Endereço completo = só aquela página (ex.: um vídeo).';
    const full = note.pin.capturedPage || '';
    $('useFullPage').hidden = !browser || !full || note.pin.mode !== 'address' || full === normalizeAddr(note.pin.address);
  }

  // lembrete
  $('schedOff').hidden = !!note.schedule;
  $('schedOn').hidden = !note.schedule;
  $('dateRow').hidden = $('repeat').value !== 'once';
  if (!$('date').value) $('date').value = todayIso();
  if (note.schedule) {
    const rep = { once: 'uma vez', daily: 'todo dia', weekdays: 'dias úteis' }[note.schedule.repeat];
    $('schedStatus').textContent = note.nextAt
      ? `Aparece em ${fmtDate(note.nextAt)} (${rep}).`
      : `Lembrete das ${note.schedule.time} já passou.`;
  }
}

async function update(patch) {
  const n = await api.invoke('postit:update', id, patch);
  if (n) {
    note = n;
    render();
  }
}

$('font').onchange = () => update({ font: $('font').value });
$('fontSize').oninput = () => update({ fontSize: +$('fontSize').value });
$('opacity').oninput = () => update({ opacity: +$('opacity').value });
$('width').onchange = () => update({ width: +$('width').value });
$('height').onchange = () => update({ height: +$('height').value });
$('saveDefault').onclick = async () => {
  await update({ saveAsDefault: true });
  $('saveDefault').textContent = '✔ Salvo como padrão';
  setTimeout(() => ($('saveDefault').textContent = 'Usar este visual nas próximas notas'), 1800);
};

$('pick').onclick = () => api.invoke(note.picking ? 'postit:cancel-pick' : 'postit:start-pick', id);
for (const r of document.querySelectorAll('input[name=pinMode]')) r.onchange = () => update({ pinMode: r.value });
$('pinMatch').oninput = () => update({ pinMatch: $('pinMatch').value });
let addrTimer = null;
$('pinAddress').oninput = () => {
  clearTimeout(addrTimer);
  addrTimer = setTimeout(() => update({ pinAddress: $('pinAddress').value }), 300);
};
$('useFullPage').onclick = () => {
  $('pinAddress').value = note.pin.capturedPage;
  update({ pinAddress: note.pin.capturedPage });
};
$('unpin').onclick = async () => {
  note = await api.invoke('postit:unpin', id);
  render();
};

$('repeat').onchange = render;
$('schedule').onclick = () => {
  const time = $('time').value;
  if (!time) return;
  update({ schedule: { time, repeat: $('repeat').value, date: $('date').value } });
};
$('unschedule').onclick = () => update({ schedule: null });

// Excluir: vai para a Lixeira, com "Desfazer" (nada é apagado de vez por aqui)
$('delete').onclick = async () => {
  await api.invoke('postit:delete', id);
  $('trashed').hidden = false;
};
$('undo').onclick = async () => {
  note = await api.invoke('postit:restore', id);
  $('trashed').hidden = true;
  render();
};
$('closeTrashed').onclick = () => api.invoke('postit:close-settings');
$('openCentral').onclick = () => api.invoke('postit:open-central');
$('done').onclick = () => api.invoke('postit:close-settings');

api.on('postit:state', (n) => {
  if (n.id !== id) return;
  note = n;
  render();
});
api.invoke('app:version').then((v) => ($('version').textContent = `Canivete Suíço v${v}`));
api.invoke('postit:get', id).then((n) => {
  note = n;
  render();
});
