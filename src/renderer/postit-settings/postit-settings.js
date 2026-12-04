'use strict';
const api = window.canivete;
const id = new URLSearchParams(location.search).get('id');
const $ = (x) => document.getElementById(x);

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
    $('pinStatus').textContent = `Fixada em ${note.pinLabel}.`;
    $('modeProgram').textContent = `Em qualquer janela do ${note.pinLabel.split(':')[0]}`;
    for (const r of document.querySelectorAll('input[name=pinMode]')) r.checked = r.value === note.pin.mode;
    if (document.activeElement !== $('pinMatch')) $('pinMatch').value = note.pin.match || '';
    $('pinMatch').disabled = note.pin.mode !== 'title';
    $('sampleTitle').textContent = note.pin.sampleTitle ? `Título capturado: ${note.pin.sampleTitle}` : '';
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

let confirmTimer = null;
$('delete').onclick = () => {
  const b = $('delete');
  if (!b.classList.contains('confirm')) {
    b.classList.add('confirm');
    b.textContent = 'Clique de novo para excluir de vez';
    confirmTimer = setTimeout(() => {
      b.classList.remove('confirm');
      b.textContent = 'Excluir esta nota';
    }, 3000);
    return;
  }
  clearTimeout(confirmTimer);
  api.invoke('postit:delete', id);
};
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
