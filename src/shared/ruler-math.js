'use strict';
/**
 * Matemática pura da régua e da leitura do EDID do monitor.
 * Sem dependências do Electron para poder ser testada com `node --test`.
 */

const MM_PER_INCH = 25.4;
/** Windows assume 96 DPI lógicos quando não sabe o tamanho físico da tela. */
const FALLBACK_DIP_PER_MM = 96 / MM_PER_INCH;

/**
 * Lê o tamanho físico (mm) e a resolução nativa do bloco base do EDID (128 bytes).
 * Prefere o primeiro "detailed timing descriptor" (precisão de mm);
 * se não existir, usa os bytes 21/22 (precisão de cm).
 * @param {Uint8Array|Buffer} edid
 */
function parseEdid(edid) {
  if (!edid || edid.length < 128) return null;
  const header = [0x00, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x00];
  for (let i = 0; i < 8; i++) if (edid[i] !== header[i]) return null;

  const mfg = ((edid[8] << 8) | edid[9]) >>> 0;
  const manufacturer = String.fromCharCode(
    ((mfg >> 10) & 0x1f) + 64,
    ((mfg >> 5) & 0x1f) + 64,
    (mfg & 0x1f) + 64
  );
  const productCode = edid[10] | (edid[11] << 8);

  let widthMm = 0;
  let heightMm = 0;
  let nativeW = 0;
  let nativeH = 0;
  let precision = 'none';

  const d = 54; // primeiro descriptor
  const pixelClock = edid[d] | (edid[d + 1] << 8);
  if (pixelClock !== 0) {
    nativeW = edid[d + 2] | ((edid[d + 4] & 0xf0) << 4);
    nativeH = edid[d + 5] | ((edid[d + 7] & 0xf0) << 4);
    widthMm = edid[d + 12] | ((edid[d + 14] & 0xf0) << 4);
    heightMm = edid[d + 13] | ((edid[d + 14] & 0x0f) << 8);
    if (widthMm > 0 && heightMm > 0) precision = 'mm';
  }

  // Alguns monitores informam o tamanho em cm no descriptor (ex.: 52 x 29) por engano.
  // Se o descriptor parece ser cm (bate com os bytes 21/22), converte.
  const cmW = edid[21];
  const cmH = edid[22];
  if (precision === 'mm' && cmW > 0 && widthMm === cmW && heightMm === cmH) {
    widthMm *= 10;
    heightMm *= 10;
    precision = 'cm';
  }
  if (precision === 'none' && cmW > 0 && cmH > 0) {
    widthMm = cmW * 10;
    heightMm = cmH * 10;
    precision = 'cm';
  }
  if (precision === 'none') return null;

  return { manufacturer, productCode, widthMm, heightMm, nativeW, nativeH, precision };
}

/**
 * Escolhe, entre os monitores lidos do EDID, qual corresponde a uma tela do Electron.
 * @param {{physW:number, physH:number}} screenInfo resolução física atual da tela
 * @param {Array} monitors saída de parseEdid (+ campo id)
 * @param {number} totalScreens quantidade de telas do Electron
 */
function matchMonitor(screenInfo, monitors, totalScreens) {
  if (!monitors || monitors.length === 0) return null;
  if (monitors.length === 1 && totalScreens === 1) return monitors[0];

  const { physW, physH } = screenInfo;
  const same = (m) =>
    (m.nativeW === physW && m.nativeH === physH) || (m.nativeW === physH && m.nativeH === physW);
  const exact = monitors.filter(same);
  if (exact.length === 1) return exact[0];

  // Sem resolução nativa igual: escolhe o de proporção mais parecida.
  const screenRatio = Math.max(physW, physH) / Math.min(physW, physH);
  const pool = exact.length > 1 ? exact : monitors;
  let best = null;
  let bestDiff = Infinity;
  for (const m of pool) {
    const r = Math.max(m.widthMm, m.heightMm) / Math.min(m.widthMm, m.heightMm);
    const diff = Math.abs(r - screenRatio);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = m;
    }
  }
  // Se for ambíguo (vários iguais em telas diferentes) ainda devolve o melhor palpite;
  // a calibração manual cobre o resto.
  return best;
}

/**
 * Converte o tamanho físico em "DIPs por mm" (unidade de coordenadas do Electron/Windows).
 * @param {{physW:number, physH:number, scaleFactor:number}} screenInfo
 * @param {{widthMm:number, heightMm:number}|null} monitor
 * @param {number} calibration fator multiplicativo (1 = sem ajuste)
 */
function computeDipPerMm(screenInfo, monitor, calibration = 1) {
  const { physW, physH, scaleFactor } = screenInfo;
  const k = calibration > 0 ? calibration : 1;
  if (!monitor || !monitor.widthMm || !monitor.heightMm) {
    return { x: FALLBACK_DIP_PER_MM * k, y: FALLBACK_DIP_PER_MM * k, source: 'fallback' };
  }
  // Tela girada (retrato) → troca largura/altura físicas.
  const screenLandscape = physW >= physH;
  const monLandscape = monitor.widthMm >= monitor.heightMm;
  const wMm = screenLandscape === monLandscape ? monitor.widthMm : monitor.heightMm;
  const hMm = screenLandscape === monLandscape ? monitor.heightMm : monitor.widthMm;
  const pxPerMmX = physW / wMm;
  const pxPerMmY = physH / hMm;
  return {
    x: (pxPerMmX / scaleFactor) * k,
    y: (pxPerMmY / scaleFactor) * k,
    source: monitor.precision === 'mm' ? 'edid' : 'edid-cm'
  };
}

/**
 * Novo fator de calibração a partir de uma medição com régua real.
 * Se a régua na tela diz `expected` e a régua real mediu `measured`,
 * a tela está desenhando `measured/expected` do tamanho certo → multiplica por expected/measured.
 */
function calibrationFromMeasurement(currentFactor, expected, measured) {
  if (!(expected > 0) || !(measured > 0)) return currentFactor;
  const next = currentFactor * (expected / measured);
  return Math.min(Math.max(next, 0.2), 5);
}

/**
 * Tamanho da janela da régua em DIPs (inteiros, arredondados para cima).
 * O desenho interno usa o valor fracionário exato, então o arredondamento não afeta a medida.
 */
function rulerWindowSize({ lengthMm, orientation, dipPerMm, thicknessMm = 32, endMarginMm = 5 }) {
  const along = orientation === 'vertical' ? dipPerMm.y : dipPerMm.x;
  const across = orientation === 'vertical' ? dipPerMm.x : dipPerMm.y;
  const long = Math.ceil((lengthMm + endMarginMm * 2) * along);
  const short = Math.ceil(thicknessMm * across);
  return orientation === 'vertical' ? { width: short, height: long } : { width: long, height: short };
}

/**
 * Lista de traços da régua (em mm a partir do zero).
 * @returns {Array<{mm:number, level:0|1|2|3, label?:string}>} level 0 = maior
 */
function buildTicks(lengthMm, unit) {
  const ticks = [];
  if (unit === 'in') {
    const step = MM_PER_INCH / 16;
    const n = Math.floor(lengthMm / step + 1e-6);
    for (let i = 0; i <= n; i++) {
      const level = i % 16 === 0 ? 0 : i % 8 === 0 ? 1 : i % 4 === 0 ? 2 : 3;
      ticks.push({ mm: i * step, level, label: i % 16 === 0 ? String(i / 16) : undefined });
    }
  } else {
    const n = Math.floor(lengthMm + 1e-6);
    for (let i = 0; i <= n; i++) {
      const level = i % 10 === 0 ? 0 : i % 5 === 0 ? 1 : 2;
      let label;
      if (i % 10 === 0) label = unit === 'mm' ? String(i) : String(i / 10);
      ticks.push({ mm: i, level, label });
    }
  }
  return ticks;
}

const RulerMath = {
  MM_PER_INCH,
  FALLBACK_DIP_PER_MM,
  parseEdid,
  matchMonitor,
  computeDipPerMm,
  calibrationFromMeasurement,
  rulerWindowSize,
  buildTicks
};

// Funciona tanto no Node (processo principal / testes) quanto no navegador (<script>).
if (typeof module !== 'undefined' && module.exports) module.exports = RulerMath;
else if (typeof window !== 'undefined') window.RulerMath = RulerMath;
