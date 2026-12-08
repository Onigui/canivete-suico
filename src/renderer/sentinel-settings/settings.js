'use strict';
const api = window.canivete;
const id = new URLSearchParams(location.search).get('id');
const $ = (x) => document.getElementById(x);
let s = null;

const SENS_HINT = {
  alta: 'Alta: até um número pequeno mudando conta.',
  media: 'Média: ignora detalhes mínimos (recomendado).',
  baixa: 'Baixa: só mudanças grandes na área.'
};
const STATE = {
  watching: 'Vigiando.',
  paused: 'Pausada.',
  alerted: 'Avisou! Clique em ▶ na etiqueta para voltar a vigiar.',
  waiting: 'Esperando a janela voltar (está minimizada).',
  closed: 'A janela vigiada foi fechada. Marque outra área.'
};

function render() {
  if (!s) return;
  if (document.activeElement !== $('name')) $('name').value = s.name;
  let st = STATE[s.status] || '';
  if (s.alertedAt && s.status !== 'paused') {
    st += ` Último aviso: ${new Date(s.alertedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.`;
  }
  $('state').textContent = st;
  $('state').className = 'status ' + (s.status === 'alerted' || s.status === 'closed' ? 'bad' : 'ok');
  for (const r of document.querySelectorAll('input[name=mode]')) r.checked = r.value === s.settings.mode;
  $('stillRow').hidden = s.settings.mode !== 'still';
  if (document.activeElement !== $('stillSeconds')) $('stillSeconds').value = s.settings.stillSeconds;
  for (const b of $('sensitivity').children) b.classList.toggle('on', b.dataset.v === s.settings.sensitivity);
  $('sensHint').textContent = SENS_HINT[s.settings.sensitivity];
  $('interval').value = String(s.settings.interval);
  $('sound').checked = s.settings.sound;
  $('notify').checked = s.settings.notify;
  $('afterAlert').value = s.settings.afterAlert;
  $('follow').checked = !!s.pinLabel;
  $('followLabel').textContent = s.pinLabel ? `Acompanhar a janela do ${s.pinLabel}` : 'Acompanhar a janela onde a área está';
  $('followHint').textContent = s.pinLabel
    ? 'A área se move junto com a janela e continua sendo vigiada mesmo com outra janela por cima.'
    : 'Desligado: vigia um pedaço fixo da tela (o que estiver na frente ali).';
}

async function update(patch) {
  const v = await api.invoke('sentinel:update', id, patch);
  if (v) {
    s = v;
    render();
  }
}

let nameTimer = null;
$('name').oninput = () => {
  clearTimeout(nameTimer);
  nameTimer = setTimeout(() => update({ name: $('name').value }), 300);
};
for (const r of document.querySelectorAll('input[name=mode]')) r.onchange = () => update({ mode: r.value });
$('stillSeconds').onchange = () => update({ stillSeconds: +$('stillSeconds').value });
for (const b of $('sensitivity').children) b.onclick = () => update({ sensitivity: b.dataset.v });
$('interval').onchange = () => update({ interval: +$('interval').value });
$('sound').onchange = () => update({ sound: $('sound').checked });
$('notify').onchange = () => update({ notify: $('notify').checked });
$('afterAlert').onchange = () => update({ afterAlert: $('afterAlert').value });
$('follow').onchange = () => update({ followWindow: $('follow').checked });
$('reselect').onclick = () => api.invoke('sentinel:reselect', id);
$('remove').onclick = () => api.invoke('sentinel:remove', id);
$('done').onclick = () => api.invoke('sentinel:close-settings');

api.on('sentinel:state', (v) => {
  if (v.id !== id) return;
  s = v;
  render();
});
api.invoke('app:version').then((v) => ($('version').textContent = `Canivete Suíço v${v}`));
api.invoke('sentinel:get', id).then((v) => {
  s = v;
  render();
});
