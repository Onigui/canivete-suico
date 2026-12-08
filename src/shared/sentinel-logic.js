'use strict';
/**
 * Detecção da Sentinela de tela (pura, sem Electron: roda no navegador e nos testes).
 *
 * Cada verificação gera uma "amostra": a área vigiada reduzida, em cores (R, G, B por ponto).
 * Comparar em cores (e não só o brilho) pega trocas como vermelho → verde, que têm brilho parecido.
 * Dois modos:
 *   change → avisa quando a área ficar diferente da referência (o estado de quando começou a vigiar)
 *   still  → avisa quando a área, depois de estar mudando, PARA de mudar por X segundos
 *            (barra de progresso que terminou, renderização que acabou)
 */
(function (root) {
  const SENSITIVITY = {
    alta: 0.002, // 0,2% da área já conta (um número que muda, um ícone pequeno)
    media: 0.01, // 1%
    baixa: 0.05 // 5% (só mudanças grandes)
  };
  const PIXEL_TOLERANCE = 28; // diferença mínima (0-255) em algum canal de cor para o ponto contar como mudado
  const CHANNELS = 3; // R, G, B

  /** Fração (0..1) de pontos diferentes entre duas amostras; null se não dá para comparar. */
  function diff(a, b, tolerance = PIXEL_TOLERANCE, channels = CHANNELS) {
    if (!a || !b || a.length !== b.length || !a.length) return null;
    const points = Math.floor(a.length / channels);
    let changed = 0;
    for (let p = 0; p < points; p++) {
      const i = p * channels;
      for (let c = 0; c < channels; c++) {
        if (Math.abs(a[i + c] - b[i + c]) > tolerance) {
          changed++;
          break;
        }
      }
    }
    return changed / points;
  }

  /** Converte pixels RGBA (do canvas) em amostra RGB (descarta a transparência). */
  function toSample(rgba) {
    const out = new Uint8Array((rgba.length / 4) * 3);
    for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
      out[j] = rgba[i];
      out[j + 1] = rgba[i + 1];
      out[j + 2] = rgba[i + 2];
    }
    return out;
  }

  /** Tamanho reduzido da amostra (até 240 de largura, mantendo a proporção). */
  function sampleSize(w, h, max = 240) {
    const k = Math.min(1, max / Math.max(1, w));
    return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
  }

  function createDetector(opts = {}) {
    const state = {
      mode: opts.mode === 'still' ? 'still' : 'change',
      threshold: SENSITIVITY[opts.sensitivity] || SENSITIVITY.media,
      stillMs: Math.max(2000, (opts.stillSeconds || 10) * 1000),
      channels: opts.channels || CHANNELS,
      ref: null,
      prev: null,
      moving: false,
      lastChange: 0
    };

    return {
      /** Recomeça do zero (nova referência na próxima amostra). */
      reset() {
        state.ref = null;
        state.prev = null;
        state.moving = false;
        state.lastChange = 0;
      },
      configure(o) {
        if (o.mode) state.mode = o.mode === 'still' ? 'still' : 'change';
        if (o.sensitivity) state.threshold = SENSITIVITY[o.sensitivity] || SENSITIVITY.media;
        if (o.stillSeconds) state.stillMs = Math.max(2000, o.stillSeconds * 1000);
        this.reset();
      },
      /**
       * Processa uma amostra. Retorna { alert, changed, moving }.
       * changed = fração diferente (da referência no modo change; da amostra anterior no modo still).
       */
      step(sample, now = Date.now()) {
        if (!state.ref || (state.ref && state.ref.length !== sample.length)) {
          state.ref = sample;
          state.prev = sample;
          state.moving = false;
          return { alert: false, changed: 0, moving: false };
        }
        if (state.mode === 'change') {
          const d = diff(state.ref, sample, PIXEL_TOLERANCE, state.channels) || 0;
          state.prev = sample;
          return { alert: d > state.threshold, changed: d, moving: false };
        }
        // modo "parou de mudar"
        const d = diff(state.prev, sample, PIXEL_TOLERANCE, state.channels) || 0;
        state.prev = sample;
        if (d > state.threshold) {
          state.moving = true;
          state.lastChange = now;
          return { alert: false, changed: d, moving: true };
        }
        if (state.moving && now - state.lastChange >= state.stillMs) {
          state.moving = false;
          return { alert: true, changed: d, moving: false };
        }
        return { alert: false, changed: d, moving: state.moving };
      },
      get mode() {
        return state.mode;
      },
      get moving() {
        return state.moving;
      }
    };
  }

  /** Recorte (0..1) da área dentro da imagem capturada (tela inteira ou janela). */
  function cropRatios(region, source) {
    return {
      x: (region.x - source.x) / source.width,
      y: (region.y - source.y) / source.height,
      w: region.width / source.width,
      h: region.height / source.height
    };
  }

  /** Janela mais à frente que contém o ponto (para acompanhar a janela da área marcada). */
  function windowAt(point, windows) {
    return (windows || []).find(
      (w) =>
        !w.minimized &&
        !w.clickThrough &&
        w.bounds &&
        point.x >= w.bounds.x &&
        point.y >= w.bounds.y &&
        point.x < w.bounds.x + w.bounds.width &&
        point.y < w.bounds.y + w.bounds.height
    ) || null;
  }

  const api = { SENSITIVITY, PIXEL_TOLERANCE, CHANNELS, diff, toSample, sampleSize, createDetector, cropRatios, windowAt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SentinelLogic = api;
})(typeof window !== 'undefined' ? window : globalThis);
