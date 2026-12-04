'use strict';
const api = window.canivete;
const $ = (id) => document.getElementById(id);

const MM = { cm: 10, mm: 1, in: 25.4 };
const PRESETS_MM = { cm: [100, 150, 200, 300], mm: [100, 150, 200, 300], in: [101.6, 152.4, 304.8] };
const COLORS = ['#f7d354', '#ffffff', '#9be7ff', '#b8f2a6', '#ffb3c7', '#2b2d33'];
const CARD_W_MM = 85.6;
const CARD_H_MM = 53.98;
const CARD_R_MM = 3.18;

let s = null;

const fmt = (mm, unit) => {
  const v = mm / MM[unit];
  return unit === 'in' ? +v.toFixed(2) : +v.toFixed(1);
};
const unitLabel = (u) => (u === 'in' ? 'pol' : u);

function render() {
  if (!s) return;
  const { config, rulerMetrics: rm, settingsMetrics: sm } = s;
  const unit = config.unit;

  // tamanho
  if (document.activeElement !== $('length')) $('length').value = fmt(config.lengthMm, unit);
  $('length').step = unit === 'in' ? 0.25 : unit === 'mm' ? 5 : 1;
  $('lengthUnit').textContent = unitLabel(unit);
  $('maxHint').textContent = `Cabe até ${fmt(s.maxLengthMm, unit)} ${unitLabel(unit)} neste monitor.`;
  const presets = $('presets');
  presets.innerHTML = '';
  for (const mm of PRESETS_MM[unit]) {
    if (mm > s.maxLengthMm) continue;
    const b = document.createElement('button');
    b.textContent = `${fmt(mm, unit)} ${unitLabel(unit)}`;
    b.classList.toggle('on', Math.abs(mm - config.lengthMm) < 0.5);
    b.onclick = () => update({ lengthMm: mm });
    presets.appendChild(b);
  }
  for (const b of $('unit').children) b.classList.toggle('on', b.dataset.v === unit);
  for (const b of $('orientation').children) b.classList.toggle('on', b.dataset.v === config.orientation);

  // aparência
  const sw = $('swatches');
  sw.innerHTML = '';
  for (const c of COLORS) {
    const b = document.createElement('button');
    b.style.background = c;
    b.title = c;
    b.classList.toggle('on', c.toLowerCase() === config.color.toLowerCase());
    b.onclick = () => update({ color: c });
    sw.appendChild(b);
  }
  const custom = document.createElement('input');
  custom.type = 'color';
  custom.value = config.color;
  custom.title = 'Outra cor';
  custom.onchange = () => update({ color: custom.value });
  sw.appendChild(custom);
  $('opacity').value = config.opacity;

  // calibração
  const st = $('calStatus');
  let text;
  if (rm.source === 'fallback') {
    text = rm.calibrated
      ? `Calibrada manualmente (ajuste ${(rm.factor * 100).toFixed(1)}%). Tamanho físico da tela não foi detectado.`
      : 'Não consegui ler o tamanho físico deste monitor. Calibre com uma das opções abaixo para medidas exatas.';
  } else {
    const m = rm.monitor;
    text = `Monitor detectado: ${m.widthMm} × ${m.heightMm} mm (${m.precision === 'mm' ? 'precisão de mm' : 'precisão de cm'}).`;
    text += rm.calibrated ? ` Ajuste fino aplicado: ${(rm.factor * 100).toFixed(1)}%.` : ' Confira com um cartão ou régua real; se precisar, ajuste abaixo.';
  }
  st.textContent = text;
  st.className = 'status ' + (rm.source === 'fallback' && !rm.calibrated ? 'bad' : 'ok');

  // cartão em tamanho real no monitor desta janela
  const card = $('card');
  card.style.width = `${CARD_W_MM * sm.dipPerMm.x}px`;
  card.style.height = `${CARD_H_MM * sm.dipPerMm.y}px`;
  card.style.borderRadius = `${CARD_R_MM * sm.dipPerMm.x}px`;
  $('otherDisplay').hidden = s.sameDisplay;

  $('expUnit').textContent = unitLabel(unit);
  $('measUnit').textContent = unitLabel(unit);
}

async function update(patch) {
  s = await api.invoke('settings:update-ruler', patch);
  render();
}

$('length').addEventListener('change', () => {
  const v = parseFloat(String($('length').value).replace(',', '.'));
  if (v > 0) update({ lengthMm: Math.min(v * MM[s.config.unit], s.maxLengthMm) });
});
for (const b of $('unit').children) b.onclick = () => update({ unit: b.dataset.v });
for (const b of $('orientation').children) b.onclick = () => update({ orientation: b.dataset.v });
$('opacity').addEventListener('input', () => update({ opacity: parseFloat($('opacity').value) }));

for (const b of document.querySelectorAll('.adjust button')) {
  b.onclick = async () => {
    s = await api.invoke('settings:nudge-calibration', 'settings', parseFloat(b.dataset.step));
    render();
  };
}

$('applyMeasure').onclick = async () => {
  const unit = s.config.unit;
  const exp = parseFloat(String($('expected').value).replace(',', '.'));
  const meas = parseFloat(String($('measured').value).replace(',', '.'));
  if (!(exp > 0) || !(meas > 0)) return;
  s = await api.invoke('settings:calibrate-from-measure', exp * MM[unit], meas * MM[unit]);
  $('measured').value = '';
  render();
};
$('resetCal').onclick = async () => {
  s = await api.invoke('settings:reset-calibration', 'ruler');
  render();
};
$('done').onclick = () => api.invoke('settings:close');

api.on('settings:refresh', (state) => {
  s = state;
  render();
});
api.invoke('app:version').then((v) => ($('version').textContent = `Canivete Suíço v${v}`));
api.invoke('settings:get').then((state) => {
  s = state;
  render();
});
