'use strict';
const api = window.canivete;
const body = document.body;
const core = document.getElementById('core');
const toolsEl = document.getElementById('tools');
const raysEl = document.getElementById('rays');
const badge = document.getElementById('badge');

const RADIUS = 105; // distância do centro até cada ferramenta
const MIN_SLOTS = 8; // poucas ferramentas ficam agrupadas a partir do topo
const ICON_R = 30; // raio do círculo clicável do ícone
const NEED = RADIUS + 32; // espaço necessário até a borda para um raio caber
let space = null; // espaço livre até as bordas da tela (vem do processo principal)

/**
 * Ângulos de cada ferramenta. Longe das bordas: círculo completo começando no topo.
 * Perto de uma borda: leque virado para o lado livre (o ícone fica parado).
 */
function toolAngles(n) {
  const blocked = space
    ? { left: space.left < NEED, right: space.right < NEED, up: space.up < NEED, down: space.down < NEED }
    : {};
  const dx = (blocked.left ? 1 : 0) - (blocked.right ? 1 : 0);
  const dy = (blocked.up ? 1 : 0) - (blocked.down ? 1 : 0);
  if (!dx && !dy) {
    const slots = Math.max(n, MIN_SLOTS);
    return Array.from({ length: n }, (_, i) => -Math.PI / 2 + (i / slots) * Math.PI * 2);
  }
  const center = Math.atan2(dy, dx);
  const span = dx && dy ? Math.PI / 2 : Math.PI; // canto: 90°, borda: 180°
  const step = n > 1 ? Math.min(Math.PI / 4, span / (n - 1)) : 0;
  // mesma ordem do círculo: primeira ferramenta em cima (empate: da esquerda para a direita)
  return Array.from({ length: n }, (_, i) => center + (i - (n - 1) / 2) * step).sort(
    (a, b) => Math.sin(a) - Math.sin(b) || Math.cos(a) - Math.cos(b)
  );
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
  const angles = toolAngles(tools.length);
  tools.forEach((t, i) => {
    const angle = angles[i];
    const x = Math.cos(angle) * RADIUS;
    const y = Math.sin(angle) * RADIUS;
    const btn = document.createElement('button');
    btn.className = 'tool' + (t.open ? ' open' : '');
    btn.title = t.name;
    btn.innerHTML = `${t.icon}<span class="label">${t.name}</span>`;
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

renderTools();
