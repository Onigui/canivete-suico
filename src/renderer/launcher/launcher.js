'use strict';
const api = window.canivete;
const body = document.body;
const core = document.getElementById('core');
const toolsEl = document.getElementById('tools');
const raysEl = document.getElementById('rays');
const badge = document.getElementById('badge');

const RADIUS = 105; // distância do centro até cada ferramenta
const ICON_R = 30; // raio do círculo clicável do ícone
let space = null; // espaço livre até as bordas da tela (vem do processo principal)

/** Posição de cada ferramenta: sol completo com espaço; perto da borda, espalhadas pelo pedaço livre (e raios mais longos se faltar lugar). */
function toolLayout(n) {
  return SunLayout.layout(n, space, { radius: RADIUS });
}

/* ---------- raios decorativos ---------- */
(function drawRays() {
  const ns = 'http://www.w3.org/2000/svg';
  const c = document.createElementNS(ns, 'circle');
  c.setAttribute('cx', 150);
  c.setAttribute('cy', 150);
  c.setAttribute('r', 40);
  raysEl.appendChild(c);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const long = i % 2 === 0;
    const l = document.createElementNS(ns, 'line');
    l.setAttribute('x1', 150 + Math.cos(a) * 44);
    l.setAttribute('y1', 150 + Math.sin(a) * 44);
    l.setAttribute('x2', 150 + Math.cos(a) * (long ? 72 : 60));
    l.setAttribute('y2', 150 + Math.sin(a) * (long ? 72 : 60));
    raysEl.appendChild(l);
  }
})();

/* ---------- ferramentas ---------- */
async function renderTools() {
  const tools = await api.invoke('tools:list');
  toolsEl.innerHTML = '';
  const { points } = toolLayout(tools.length);
  tools.forEach((t, i) => {
    const { a: angle, r: radius } = points[i];
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    const btn = document.createElement('button');
    btn.className = 'tool' + (t.open ? ' open' : '');
    btn.setAttribute('aria-label', t.name);
    btn.innerHTML = t.icon;
    btn.addEventListener('mouseenter', () => showTip(t.name, btn));
    btn.addEventListener('mouseleave', hideTip);
    btn.dataset.x = x;
    btn.dataset.y = y;
    btn.style.transitionDelay = `${i * 30}ms`;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      api.invoke('tools:open', t.id);
    });
    toolsEl.appendChild(btn);
  });
  positionTools();
}

/* ---------- nome da ferramenta: perto do ícone central, sempre inteiro dentro da janela e da tela ---------- */
const tip = document.getElementById('tip');
/**
 * Testa vários lugares (em volta do botão apontado e do ícone central) e escolhe o que não cobre
 * botões, fica inteiro na janela do sol e na tela, e está mais perto do botão.
 */
function showTip(name, btn) {
  tip.textContent = name;
  tip.hidden = false;
  const W = window.innerWidth;
  const H = window.innerHeight;
  const w = tip.offsetWidth;
  const h = tip.offsetHeight;
  const s = space || { left: 1e4, right: 1e4, up: 1e4, down: 1e4 };
  const box = {
    l: Math.max(4, W / 2 - s.left + 4),
    t: Math.max(4, H / 2 - s.up + 4),
    r: Math.min(W - 4, W / 2 + s.right - 4),
    b: Math.min(H - 4, H / 2 + s.down - 4)
  };
  const rects = [...toolsEl.children].map((b) => ({ el: b, r: b.getBoundingClientRect() }));
  rects.push({ el: core, r: core.getBoundingClientRect() });
  const me = btn.getBoundingClientRect();
  const mx = (me.left + me.right) / 2;
  const my = (me.top + me.bottom) / 2;
  const cands = [];
  const g = 4;
  for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    let x = dx === 0 ? mx - w / 2 : dx > 0 ? me.right + g : me.left - g - w;
    let y = dy === 0 ? my - h / 2 : dy > 0 ? me.bottom + g : me.top - g - h;
    cands.push([x, y]);
  }
  cands.push([W / 2 - w / 2, H / 2 + ICON_R + 8], [W / 2 - w / 2, H / 2 - ICON_R - 8 - h]);
  const overlap = (a, b) => Math.max(0, Math.min(a.r, b.right) - Math.max(a.l, b.left)) * Math.max(0, Math.min(a.b, b.bottom) - Math.max(a.t, b.top));
  let best = null;
  for (let [x, y] of cands) {
    // empurra para dentro da área visível
    x = Math.min(Math.max(x, box.l), box.r - w);
    y = Math.min(Math.max(y, box.t), box.b - h);
    const rr = { l: x, t: y, r: x + w, b: y + h };
    let cost = 0;
    for (const o of rects) cost += overlap(rr, o.r) * (o.el === btn ? 20 : 1);
    if (x < box.l - 0.5 || y < box.t - 0.5 || x + w > box.r + 0.5 || y + h > box.b + 0.5) cost += 1e6;
    cost += Math.hypot(x + w / 2 - mx, y + h / 2 - my) * 0.5;
    if (!best || cost < best.cost) best = { x, y, cost };
  }
  tip.style.left = `${Math.round(best.x)}px`;
  tip.style.top = `${Math.round(best.y)}px`;
}
function hideTip() {
  tip.classList.remove('show');
  tip.hidden = true;
}

function positionTools() {
  const open = body.classList.contains('expanded');
  for (const b of toolsEl.children) {
    b.style.transform = open ? `translate(${b.dataset.x}px, ${b.dataset.y}px) scale(1)` : 'translate(0,0) scale(0.2)';
  }
}

function setUiExpanded(v, freeSpace) {
  if (v) space = freeSpace || null;
  body.classList.toggle('expanded', v);
  body.classList.toggle('collapsed', !v);
  if (!v) hideTip();
  if (v) renderTools();
  else positionTools();
}

/* ---------- só o círculo do ícone recebe o mouse quando fechado ---------- */
let pressing = false;
let overIcon = false;
function setOverIcon(v) {
  if (v === overIcon) return;
  overIcon = v;
  api.invoke('launcher:hover-icon', v);
}
document.addEventListener('mousemove', (e) => {
  if (body.classList.contains('expanded') || pressing) return;
  const d = Math.hypot(e.clientX - window.innerWidth / 2, e.clientY - window.innerHeight / 2);
  setOverIcon(d <= ICON_R);
});
document.addEventListener('mouseleave', () => {
  if (!pressing) setOverIcon(false);
});

/* ---------- clique x arrastar ---------- */

core.addEventListener('pointerdown', async (e) => {
  if (e.button !== 0) return;
  pressing = true;
  core.setPointerCapture(e.pointerId);
  if (body.classList.contains('collapsed')) await api.invoke('launcher:drag-start');
});

core.addEventListener('pointerup', async (e) => {
  if (e.button !== 0 || !pressing) return;
  pressing = false;
  const expandedNow = body.classList.contains('expanded');
  if (expandedNow) {
    api.invoke('launcher:set-expanded', false);
    return;
  }
  const { moved } = await api.invoke('launcher:drag-end');
  if (!moved) api.invoke('launcher:set-expanded', true);
});

core.addEventListener('lostpointercapture', () => {
  if (pressing) {
    pressing = false;
    api.invoke('launcher:drag-end');
  }
});

core.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  api.invoke('launcher:context-menu');
});

// clicar no espaço vazio do sol fecha
document.getElementById('sun').addEventListener('click', (e) => {
  if (e.target.id === 'sun' || e.target === raysEl) api.invoke('launcher:set-expanded', false);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') api.invoke('launcher:set-expanded', false);
});

api.on('launcher:collapse', (collapsed, freeSpace) => {
  setUiExpanded(!collapsed, freeSpace);
  if (collapsed) setOverIcon(false);
});
api.on('launcher:update-badge', (v) => {
  badge.hidden = !v;
});

/* ---------- soltar coisas no ícone: vão para a Prateleira ---------- */
const overCore = (e) => Math.hypot(e.clientX - window.innerWidth / 2, e.clientY - window.innerHeight / 2) <= ICON_R + 6;
let dropTimer = null;
function setDropping(v) {
  body.classList.toggle('dropping', v);
}
document.addEventListener('dragover', (e) => {
  if (body.classList.contains('expanded') || !overCore(e) || !DropCollect.accepts(e.dataTransfer)) {
    setDropping(false);
    return;
  }
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
  setDropping(true);
  clearTimeout(dropTimer);
  dropTimer = setTimeout(() => setDropping(false), 400);
});
document.addEventListener('dragleave', () => setDropping(false));
document.addEventListener('drop', async (e) => {
  e.preventDefault();
  setDropping(false);
  if (body.classList.contains('expanded') || !overCore(e)) return;
  const payload = await DropCollect.collect(e.dataTransfer);
  const r = await api.invoke('launcher:drop', payload);
  if (r && r.added) {
    body.classList.add('dropped');
    setTimeout(() => body.classList.remove('dropped'), 700);
  }
});
api.on('launcher:drop-hover', (v) => {
  if (!v) setDropping(false);
});

renderTools();
