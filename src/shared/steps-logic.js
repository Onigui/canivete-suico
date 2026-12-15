'use strict';
/**
 * Regras puras do Gravador de passo a passo: juntar eventos em passos, escrever cada passo em
 * português e escolher o recorte da imagem. Funciona no processo principal e nas telas (window.StepsLogic).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.StepsLogic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const DOUBLE_MS = 500;
  const DOUBLE_PX = 8;

  // Tipo do controle (acessibilidade do Windows) → como falar dele
  const CONTROLS = {
    Button: 'no botão', SplitButton: 'no botão', MenuItem: 'no menu', MenuBar: 'no menu', TabItem: 'na aba', Hyperlink: 'no link',
    Edit: 'no campo', CheckBox: 'na caixa', RadioButton: 'na opção', ComboBox: 'na lista', ListItem: 'em', TreeItem: 'em',
    DataItem: 'em', Document: 'em', Image: 'na imagem', Text: 'em', Slider: 'no controle', Spinner: 'no campo',
    Calendar: 'no calendário', Thumb: 'em', ToolBar: 'na barra de ferramentas', StatusBar: 'na barra de status', Header: 'no cabeçalho',
    HeaderItem: 'na coluna', Table: 'na tabela', Group: 'em', Custom: 'em'
  };
  // Nomes que não ajudam ("Chrome Legacy Window", nome do programa repetido etc.)
  const USELESS = /^(chrome legacy window|intermediate d3d window|desktop|área de trabalho|pane|janela|window)$/i;

  /** Tipo curto a partir de "ControlType.Button". */
  function controlKind(ct) {
    return String(ct || '').replace(/^ControlType\./, '');
  }

  function shortName(s, max = 60) {
    const t = String(s || '').replace(/\s+/g, ' ').trim();
    return t.length > max ? t.slice(0, max - 1) + '…' : t;
  }

  /** Nome amigável do programa ("Google Chrome", "Bloco de Notas"); cai para o título da janela. */
  function where(step) {
    const app = shortName(step.app, 40);
    if (app && !/^(explorer|Windows Explorer)$/i.test(app)) return app;
    if (/^(explorer|Windows Explorer)$/i.test(app)) return 'Explorador de Arquivos';
    return shortName(step.title, 50);
  }

  /** Frase do passo, no imperativo, como num tutorial. */
  function describe(step) {
    if (!step) return '';
    const place = where(step);
    const suffix = place ? ` em ${place}` : '';
    if (step.kind === 'key') return `Aperte ${step.key}${suffix}`;
    if (step.kind === 'snap') return place ? `Veja a tela${suffix}` : 'Veja a tela';
    const kind = controlKind(step.ct);
    let name = shortName(step.el);
    if (USELESS.test(name) || (name && step.app && name.toLowerCase() === String(step.app).toLowerCase())) name = '';
    let target;
    if (name) {
      const prep = CONTROLS[kind] || 'em';
      target = `${prep} "${name}"`;
    } else if (kind === 'Edit') target = 'no campo';
    else target = 'no ponto marcado';
    let verb = 'Clique';
    if (step.kind === 'double') verb = 'Clique duas vezes';
    else if (step.button === 'right') verb = 'Clique com o botão direito';
    else if (step.button === 'middle') verb = 'Clique com o botão do meio';
    let text = step.kind === 'drag' ? `Arraste a partir de ${target.replace(/^(no|na|em) /, '')}${suffix} até o ponto final` : `${verb} ${target}${suffix}`;
    if (step.kind === 'drag' && !name) text = `Arraste do ponto marcado até o ponto final${suffix}`;
    if (step.typed) text += ' e digite o texto';
    return text;
  }

  /**
   * Junta um evento do gravador na lista de passos. Devolve { steps, drop } onde drop é um arquivo
   * de imagem que pode ser apagado (segundo clique de um clique duplo).
   */
  function addEvent(steps, ev, opts = {}) {
    const list = steps.slice();
    const last = list[list.length - 1];
    if (!ev || !ev.t) return { steps: list, drop: null };
    if (ev.t === 'type') {
      if (last && !last.typed && last.kind !== 'key') list[list.length - 1] = { ...last, typed: true };
      return { steps: list, drop: null };
    }
    if (ev.t === 'drag') {
      const i = list.findIndex((s) => s.seq === ev.seq);
      if (i >= 0 && list[i].kind === 'click') list[i] = { ...list[i], kind: 'drag', x2: ev.x, y2: ev.y };
      return { steps: list, drop: null };
    }
    if (ev.t !== 'step') return { steps: list, drop: null };
    if (ev.kind === 'key' && opts.keys === false) return { steps: list, drop: ev.file };
    if (ev.kind === 'key' && (opts.ignoreKeys || []).includes(ev.key)) return { steps: list, drop: ev.file };
    const step = {
      seq: ev.seq,
      kind: ev.kind,
      button: ev.button || '',
      key: ev.key || '',
      file: ev.file,
      w: ev.w,
      h: ev.h,
      x: ev.x,
      y: ev.y,
      win: Array.isArray(ev.win) ? ev.win : null,
      title: ev.title || '',
      app: ev.app || '',
      el: ev.el || '',
      ct: ev.ct || '',
      at: ev.at || 0,
      typed: false,
      note: ''
    };
    if (
      last && step.kind === 'click' && last.kind === 'click' && step.button === 'left' && last.button === 'left' &&
      step.at - last.at <= DOUBLE_MS && Math.hypot(step.x - last.x, step.y - last.y) <= DOUBLE_PX
    ) {
      list[list.length - 1] = { ...last, kind: 'double' };
      return { steps: list, drop: step.file };
    }
    list.push(step);
    return { steps: list, drop: null };
  }

  const clamp = (v, a, b) => Math.min(Math.max(v, a), b);

  /**
   * Pedaço da imagem a mostrar: 'screen' (tela inteira), 'window' (só a janela do clique) ou
   * 'zoom' (em volta do clique). Sempre dentro da imagem; cai para a tela inteira se não der.
   */
  function cropRect(step, mode) {
    const full = { x: 0, y: 0, w: step.w, h: step.h };
    const hasPt = step.x >= 0 && step.y >= 0;
    if (mode === 'window' && step.win) {
      const [l, t, r, b] = step.win;
      const x = clamp(l, 0, step.w);
      const y = clamp(t, 0, step.h);
      const w = clamp(r, 0, step.w) - x;
      const h = clamp(b, 0, step.h) - y;
      const inside = !hasPt || (step.x >= x && step.x <= x + w && step.y >= y && step.y <= y + h);
      if (w >= 120 && h >= 80 && inside) return { x, y, w, h };
      return full;
    }
    if (mode === 'zoom' && hasPt) {
      const w = Math.min(step.w, 960);
      const h = Math.min(step.h, 600);
      const cx = step.kind === 'drag' && step.x2 != null ? (step.x + step.x2) / 2 : step.x;
      const cy = step.kind === 'drag' && step.y2 != null ? (step.y + step.y2) / 2 : step.y;
      return { x: Math.round(clamp(cx - w / 2, 0, step.w - w)), y: Math.round(clamp(cy - h / 2, 0, step.h - h)), w, h };
    }
    return full;
  }

  /** Tamanho do marcador do clique em relação ao recorte (legível em tela cheia e em zoom). */
  function markerRadius(crop) {
    return Math.round(clamp(Math.max(crop.w, crop.h) / 55, 14, 34));
  }

  /** "3 passos · 1 min 20 s" */
  function summary(steps, ms) {
    const n = steps.length;
    let t = `${n} ${n === 1 ? 'passo' : 'passos'}`;
    if (ms != null) {
      const s = Math.round(ms / 1000);
      t += ` · ${s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`}`;
    }
    return t;
  }

  /** Título padrão: "Guia de 15/12/2026 16:20" */
  function defaultTitle(date = new Date()) {
    const p = (n) => String(n).padStart(2, '0');
    return `Guia de ${p(date.getDate())}/${p(date.getMonth() + 1)}/${date.getFullYear()} ${p(date.getHours())}:${p(date.getMinutes())}`;
  }

  /** Escapa texto para HTML (exportação). */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }

  /**
   * Página única do guia (imagens já com o marcador, em data URL): abre em qualquer navegador e vira PDF.
   * images[i] corresponde a guide.steps[i].
   */
  function buildHtml(guide, images, date = new Date()) {
    const p = (n) => String(n).padStart(2, '0');
    const when = `${p(date.getDate())}/${p(date.getMonth() + 1)}/${date.getFullYear()}`;
    const steps = guide.steps
      .map((st, i) => {
        const note = st.note ? `<p class="note">${esc(st.note).replace(/\n/g, '<br>')}</p>` : '';
        const img = images[i] ? `<img src="${images[i]}" alt="Passo ${i + 1}">` : '';
        return `<section class="step"><h2><span class="n">${i + 1}</span>${esc(st.text || describe(st))}</h2>${note}${img}</section>`;
      })
      .join('\n');
    return `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(guide.title)}</title>
<style>
body{font:15px/1.5 'Segoe UI',system-ui,sans-serif;color:#222;max-width:980px;margin:0 auto;padding:24px;background:#fff}
header{border-bottom:3px solid #e5393b;margin-bottom:20px;padding-bottom:10px}
h1{font-size:24px;margin:0}.meta{color:#777;font-size:13px}
.step{margin:0 0 28px;break-inside:avoid;page-break-inside:avoid}
h2{font-size:16px;font-weight:600;display:flex;gap:10px;align-items:center;margin:0 0 8px}
.n{flex:none;width:28px;height:28px;border-radius:50%;background:#e5393b;color:#fff;display:grid;place-items:center;font-size:14px}
.note{margin:-2px 0 8px 38px;color:#555;white-space:normal}
img{max-width:100%;border:1px solid #ddd;border-radius:6px;display:block}
footer{color:#aaa;font-size:12px;text-align:center;margin-top:30px}
@media print{body{padding:0}.step{margin-bottom:18px}img{max-height:10.5cm;width:auto;max-width:100%}}
</style></head><body>
<header><h1>${esc(guide.title)}</h1><div class="meta">${guide.steps.length} ${guide.steps.length === 1 ? 'passo' : 'passos'} · ${when}</div></header>
${steps}
<footer>Feito com o Canivete Suíço</footer>
</body></html>`;
  }

  return { buildHtml, describe, addEvent, cropRect, markerRadius, summary, defaultTitle, esc, controlKind, where, DOUBLE_MS };
});
