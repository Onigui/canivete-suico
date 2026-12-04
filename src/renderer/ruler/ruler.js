'use strict';
const api = window.canivete;
const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');

const END_MARGIN_MM = 5; // espaço antes do zero e depois do fim (igual a régua escolar)
let state = null;

// comprimento dos traços em mm reais, por nível
const TICK_MM = { cm: [9, 6.5, 4], mm: [9, 6.5, 4], in: [9, 7, 5, 3.5] };

function contrastInk(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#1b1b1b' : '#f5f5f5';
}

function draw() {
  if (!state) return;
  const { config, metrics } = state;
  const vertical = config.orientation === 'vertical';
  document.body.classList.toggle('vertical', vertical);
  document.body.style.opacity = config.opacity;

  const dpr = window.devicePixelRatio || 1;
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);

  // Tudo é desenhado em pixels FÍSICOS para cada traço cair no pixel certo.
  const along = (vertical ? metrics.dipPerMm.y : metrics.dipPerMm.x) * dpr; // px físicos por mm no comprimento
  const across = (vertical ? metrics.dipPerMm.x : metrics.dipPerMm.y) * dpr; // px físicos por mm na largura
  const W = canvas.width;
  const H = canvas.height;
  const ink = contrastInk(config.color);

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);

  // corpo da régua
  const r = 2.5 * across;
  ctx.fillStyle = config.color;
  ctx.beginPath();
  ctx.roundRect(0.5, 0.5, W - 1, H - 1, r);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = Math.max(1, dpr);
  ctx.stroke();

  // Sistema de coordenadas: "a" = ao longo da régua, "b" = distância da borda de medição.
  // Horizontal: borda de medição embaixo. Vertical: borda de medição à esquerda.
  const pt = (a, b) => (vertical ? [b, a] : [a, H - b]);

  const ticks = RulerMath.buildTicks(config.lengthMm, config.unit);
  const lens = TICK_MM[config.unit] || TICK_MM.cm;
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  const fontPx = Math.round(3.4 * across);
  ctx.font = `600 ${fontPx}px "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (const t of ticks) {
    // posição exata em px físicos, alinhada ao centro do pixel para traço nítido
    const lw = t.level === 0 ? Math.max(1, Math.round(dpr * 1.2)) : Math.max(1, Math.round(dpr * 0.9));
    let a = (END_MARGIN_MM + t.mm) * along;
    a = Math.round(a - lw / 2) + lw / 2;
    const len = lens[t.level] * across;
    ctx.lineWidth = lw;
    ctx.beginPath();
    const [x1, y1] = pt(a, 0);
    const [x2, y2] = pt(a, len);
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    if (t.label !== undefined) {
      const [lx, ly] = pt(a, len + 3.2 * across);
      ctx.save();
      ctx.translate(lx, ly);
      if (vertical) ctx.rotate(Math.PI / 2);
      ctx.fillText(t.label, 0, 0);
      ctx.restore();
    }
  }

  // legenda discreta: comprimento + unidade
  const unitName = config.unit === 'in' ? 'pol' : config.unit;
  const total = config.unit === 'in' ? (config.lengthMm / 25.4).toFixed(2).replace(/\.?0+$/, '') : config.unit === 'mm' ? config.lengthMm : +(config.lengthMm / 10).toFixed(1);
  ctx.globalAlpha = 0.55;
  ctx.font = `600 ${Math.round(2.8 * across)}px "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = 'left';
  const legend = `${total} ${unitName}${metrics.source === 'fallback' && !metrics.calibrated ? '  •  calibre na engrenagem' : ''}`;
  const [gx, gy] = vertical ? [W - 4 * across, 18 * along] : [9 * along, 5 * across];
  ctx.save();
  ctx.translate(gx, gy);
  if (vertical) ctx.rotate(Math.PI / 2);
  ctx.fillText(legend, 0, 0);
  ctx.restore();
  ctx.globalAlpha = 1;
}

document.getElementById('close').addEventListener('click', () => api.invoke('ruler:close'));
document.getElementById('gear').addEventListener('click', () => api.invoke('ruler:open-settings'));

// Setas movem 1 px (Shift = 10 px) para encostar o zero com precisão.
document.addEventListener('keydown', (e) => {
  const step = e.shiftKey ? 10 : 1;
  const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
  if (moves[e.key]) {
    e.preventDefault();
    api.invoke('ruler:nudge', ...moves[e.key]);
  }
});

api.on('ruler:update', (s) => {
  state = s;
  draw();
});
window.addEventListener('resize', draw);
api.invoke('ruler:get-state').then((s) => {
  if (s) {
    state = s;
    draw();
    // dica de primeiro uso (só na horizontal, onde cabe numa linha)
    if (s.config.orientation === 'horizontal') {
      CaniveteTip.show('ruler', 'Arraste para mover • <b>setas</b> = ajuste fino • <b>⚙️</b> calibração', { compact: true });
    }
  }
});
