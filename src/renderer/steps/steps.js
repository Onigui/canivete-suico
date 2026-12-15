'use strict';
// Editor do Gravador de passo a passo: lista de guias, edição e exportação.
const api = window.canivete;
const $ = (x) => document.getElementById(x);
const MARKERS = ['#e5393b', '#f7a21b', '#2f9e5b', '#2b7de9', '#a24bd6'];

let settings = {};
let guide = null; // guia aberto
let saveTimer = null;
const images = new Map(); // arquivo → HTMLImageElement carregada

function toast(msg, opts = {}) {
  const t = $('toast');
  t.className = opts.err ? 'err' : '';
  t.textContent = msg;
  if (opts.link) {
    const a = document.createElement('a');
    a.textContent = opts.link.label;
    a.onclick = opts.link.click;
    t.appendChild(a);
  }
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), opts.ms || 2600);
}

function fmtDate(iso) {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

async function loadImage(guideId, file) {
  if (images.has(file)) return images.get(file);
  const url = await api.invoke('steps:image', guideId, file);
  if (!url) return null;
  const img = new Image();
  await new Promise((res) => {
    img.onload = res;
    img.onerror = res;
    img.src = url;
  });
  images.set(file, img);
  return img;
}

/* ---------- início ---------- */

async function showHome() {
  guide = null;
  $('home').hidden = false;
  $('guide').hidden = true;
  const list = await api.invoke('steps:list');
  const box = $('guides');
  box.innerHTML = '';
  $('noGuides').hidden = list.length > 0;
  $('savedTitle').hidden = list.length === 0;
  for (const g of list) {
    const card = document.createElement('div');
    card.className = 'gcard';
    const th = document.createElement('div');
    th.className = 'gthumb';
    if (g.first) api.invoke('steps:image', g.id, g.first).then((u) => u && (th.style.backgroundImage = `url("${u}")`));
    const info = document.createElement('div');
    info.className = 'ginfo';
    const nm = document.createElement('div');
    nm.className = 'gname';
    nm.textContent = g.title;
    const sub = document.createElement('div');
    sub.className = 'muted';
    sub.textContent = `${g.count} ${g.count === 1 ? 'passo' : 'passos'} · ${fmtDate(g.createdAt)}`;
    info.append(nm, sub);
    const del = document.createElement('button');
    del.className = 'gdel';
    del.textContent = 'Apagar';
    del.onclick = async (e) => {
      e.stopPropagation();
      if (!del.classList.contains('confirm')) {
        del.classList.add('confirm');
        del.textContent = 'Apagar mesmo?';
        setTimeout(() => {
          del.classList.remove('confirm');
          del.textContent = 'Apagar';
        }, 3000);
        return;
      }
      await api.invoke('steps:delete', g.id);
      showHome();
    };
    card.append(th, info, del);
    card.onclick = () => showGuide(g.id);
    box.appendChild(card);
  }
}

/* ---------- guia aberto ---------- */

async function showGuide(id) {
  const g = await api.invoke('steps:get', id);
  if (!g) return showHome();
  guide = g;
  $('home').hidden = true;
  $('guide').hidden = false;
  $('title').value = g.title;
  renderMode();
  renderSteps();
  $('guide').scrollTop = 0;
}

function renderMode() {
  for (const b of $('mode').children) b.classList.toggle('on', b.dataset.v === guide.mode);
  const mins = guide.durationMs ? ` · gravado em ${StepsLogic.summary([], guide.durationMs).replace(/^0 passos · /, '')}` : '';
  $('meta').textContent = `${guide.steps.length} ${guide.steps.length === 1 ? 'passo' : 'passos'} · ${fmtDate(guide.createdAt)}${mins}`;
}

const ICON = {
  up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15l6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
  del: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>'
};

function renderSteps() {
  const box = $('steps');
  box.innerHTML = '';
  guide.steps.forEach((st, i) => {
    const card = document.createElement('div');
    card.className = 'step';
    const head = document.createElement('div');
    head.className = 'shead';
    const num = document.createElement('span');
    num.className = 'num';
    num.textContent = i + 1;
    const text = document.createElement('input');
    text.className = 'stext';
    text.value = st.text || StepsLogic.describe(st);
    text.spellcheck = true;
    text.oninput = () => {
      st.text = text.value;
      queueSave();
    };
    const acts = document.createElement('div');
    acts.className = 'sacts';
    const mk = (key, title, fn, disabled, cls) => {
      const b = document.createElement('button');
      b.innerHTML = ICON[key];
      b.title = title;
      b.disabled = !!disabled;
      if (cls) b.className = cls;
      b.onclick = fn;
      acts.appendChild(b);
    };
    mk('up', 'Subir', () => move(i, -1), i === 0);
    mk('down', 'Descer', () => move(i, 1), i === guide.steps.length - 1);
    mk('del', 'Tirar este passo', () => removeStep(i), false, 'del');
    head.append(num, text, acts);

    const canvas = document.createElement('canvas');
    canvas.className = 'shot';
    canvas.width = 16;
    canvas.height = 9;
    drawStep(canvas, st, i);

    const note = document.createElement('textarea');
    note.className = 'snote';
    note.placeholder = 'Observação (opcional): uma dica, um aviso, o que preencher…';
    note.value = st.note || '';
    note.rows = st.note ? 2 : 1;
    note.oninput = () => {
      st.note = note.value;
      queueSave();
    };
    card.append(head, canvas, note);
    box.appendChild(card);
  });
}

/** Desenha o recorte do print e o marcador do clique (número, círculo e seta do arraste). */
async function drawStep(canvas, st, i, mode = guide.mode) {
  const img = await loadImage(guide.id, st.file);
  if (!img) return;
  const crop = StepsLogic.cropRect(st, mode);
  canvas.width = crop.w;
  canvas.height = crop.h;
  const g = canvas.getContext('2d');
  g.drawImage(img, crop.x, crop.y, crop.w, crop.h, 0, 0, crop.w, crop.h);
  if (st.x < 0) return;
  const color = settings.marker || '#e5393b';
  const r = StepsLogic.markerRadius(crop);
  const x = st.x - crop.x;
  const y = st.y - crop.y;
  if (st.kind === 'drag' && st.x2 != null) {
    const x2 = st.x2 - crop.x;
    const y2 = st.y2 - crop.y;
    const ang = Math.atan2(y2 - y, x2 - x);
    g.strokeStyle = color;
    g.lineWidth = Math.max(3, r / 4);
    g.setLineDash([r / 1.5, r / 3]);
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x2, y2);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(x2, y2);
    g.lineTo(x2 - r * Math.cos(ang - 0.45), y2 - r * Math.sin(ang - 0.45));
    g.lineTo(x2 - r * Math.cos(ang + 0.45), y2 - r * Math.sin(ang + 0.45));
    g.closePath();
    g.fill();
  }
  g.lineWidth = Math.max(3, r / 4.5);
  g.strokeStyle = color;
  g.fillStyle = color + '33';
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  if (st.kind === 'double') {
    g.beginPath();
    g.arc(x, y, r * 1.45, 0, Math.PI * 2);
    g.stroke();
  }
  // número do passo ao lado do círculo
  const br = Math.round(r * 0.75);
  const bx = Math.min(x + r + br * 0.4, crop.w - br - 2);
  const by = Math.max(y - r - br * 0.2, br + 2);
  g.fillStyle = color;
  g.beginPath();
  g.arc(bx, by, br, 0, Math.PI * 2);
  g.fill();
  g.lineWidth = 2;
  g.strokeStyle = '#fff';
  g.stroke();
  g.fillStyle = '#fff';
  g.font = `700 ${Math.round(br * 1.15)}px "Segoe UI", sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(i + 1), bx, by + 1);
}

function move(i, d) {
  const j = i + d;
  if (j < 0 || j >= guide.steps.length) return;
  [guide.steps[i], guide.steps[j]] = [guide.steps[j], guide.steps[i]];
  renderSteps();
  queueSave(true);
}

function removeStep(i) {
  guide.steps.splice(i, 1);
  renderSteps();
  renderMode();
  queueSave(true);
}

function queueSave(now) {
  clearTimeout(saveTimer);
  const doit = () =>
    api.invoke('steps:save', {
      id: guide.id,
      title: $('title').value,
      mode: guide.mode,
      steps: guide.steps.map((s) => ({ seq: s.seq, text: s.text, note: s.note || '' }))
    });
  if (now) return doit();
  saveTimer = setTimeout(doit, 500);
}

$('title').oninput = () => queueSave();
for (const b of $('mode').children)
  b.onclick = () => {
    guide.mode = b.dataset.v;
    renderMode();
    renderSteps();
    queueSave(true);
  };
$('back').onclick = async () => {
  clearTimeout(saveTimer);
  if (guide) await queueSave(true);
  showHome();
};

async function exportAs(kind) {
  if (!guide || !guide.steps.length) return;
  await queueSave(true);
  const btn = kind === 'pdf' ? $('pdf') : $('html');
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Preparando…';
  try {
    const shots = [];
    for (let i = 0; i < guide.steps.length; i++) {
      const c = document.createElement('canvas');
      await drawStep(c, guide.steps[i], i);
      shots.push(c.width > 16 ? c.toDataURL('image/jpeg', 0.9) : null);
    }
    const html = StepsLogic.buildHtml({ ...guide, title: $('title').value || guide.title }, shots);
    const r = await api.invoke('steps:export', guide.id, kind, html);
    if (r && r.ok) toast(kind === 'pdf' ? 'PDF salvo' : 'Página salva', { link: { label: 'Mostrar na pasta', click: () => api.invoke('steps:reveal', r.path) }, ms: 6000 });
  } catch (e) {
    toast('Não deu para exportar: ' + e.message, { err: true });
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
}
$('pdf').onclick = () => exportAs('pdf');
$('html').onclick = () => exportAs('html');

/* ---------- topo e configurações ---------- */

$('record').onclick = () => api.invoke('steps:start');
$('close').onclick = () => api.invoke('steps:close');
$('pin').onclick = async () => {
  const on = !$('pin').classList.contains('on');
  await api.invoke('steps:pin', on);
  $('pin').classList.toggle('on', on);
  $('pin').title = on ? 'Sempre por cima (clique para soltar)' : 'Deixar sempre por cima';
};
$('gear').onclick = () => ($('panel').hidden = !$('panel').hidden);
$('panelClose').onclick = () => ($('panel').hidden = true);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') $('panel').hidden = true;
});

function renderSettings() {
  const on = (id, v) => {
    for (const b of $(id).children) b.classList.toggle('on', b.dataset.v === v);
  };
  on('keys', settings.keys ? 'on' : 'off');
  on('countdown', settings.countdown ? 'on' : 'off');
  on('defMode', settings.mode);
  const box = $('marker');
  box.innerHTML = '';
  for (const c of MARKERS) {
    const b = document.createElement('button');
    b.style.background = c;
    b.title = c;
    b.classList.toggle('on', c === settings.marker);
    b.onclick = () => setting({ marker: c });
    box.appendChild(b);
  }
}
async function setting(patch) {
  settings = await api.invoke('steps:settings', patch);
  renderSettings();
  if (patch.marker && guide) renderSteps();
}
for (const b of $('keys').children) b.onclick = () => setting({ keys: b.dataset.v === 'on' });
for (const b of $('countdown').children) b.onclick = () => setting({ countdown: b.dataset.v === 'on' });
for (const b of $('defMode').children) b.onclick = () => setting({ mode: b.dataset.v });

api.on('steps:show', (id) => (id ? showGuide(id) : guide ? null : showHome()));

(async () => {
  settings = await api.invoke('steps:settings', {});
  renderSettings();
  const id = new URLSearchParams(location.search).get('guia');
  if (id) await showGuide(id);
  else await showHome();
  CaniveteTip.show('steps', 'Clique em <b>Gravar novo guia</b> e faça a tarefa: cada clique vira um passo com print. O que você digita não é gravado.');
})();
