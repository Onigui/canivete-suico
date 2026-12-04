'use strict';
/**
 * Dica de primeiro uso: aparece uma única vez por ferramenta, com "Entendi", e nunca mais.
 * Uso: CaniveteTip.show('ruler', 'Texto curto', { compact: true })
 */
(function () {
  const STYLE = `
  .cv-tip { position: absolute; z-index: 50; left: 0; right: 0; bottom: 0;
    display: flex; align-items: center; gap: 6px;
    background: rgba(24, 25, 30, 0.88); color: #f2f2f2; padding: 4px 5px 4px 8px;
    font: 11px/1.3 'Segoe UI', system-ui, sans-serif;
    -webkit-app-region: no-drag; animation: cvTipIn .25s ease; }
  .cv-tip span { flex: 1; min-width: 0; }
  .cv-tip.compact { left: 50%; right: auto; top: 30%; bottom: auto; transform: translate(-50%, -50%); white-space: nowrap;
    border-radius: 7px; padding: 4px 5px 4px 9px; font-size: 11.5px; box-shadow: 0 3px 10px rgba(0,0,0,.3); }
  .cv-tip b { color: #f7c948; font-weight: 600; }
  .cv-tip button { flex: none; border: none; border-radius: 6px; background: #f7c948; color: #1b1b1b;
    font: 600 11px 'Segoe UI', system-ui, sans-serif; padding: 3px 8px; cursor: pointer; }
  @keyframes cvTipIn { from { opacity: 0; } to { opacity: 1; } }`;

  function show(key, html, opts = {}) {
    const api = window.canivete;
    return api.invoke('tips:should-show', key).then((yes) => {
      if (!yes) return;
      if (!document.getElementById('cv-tip-style')) {
        const st = document.createElement('style');
        st.id = 'cv-tip-style';
        st.textContent = STYLE;
        document.head.appendChild(st);
      }
      const box = document.createElement('div');
      box.className = 'cv-tip' + (opts.compact ? ' compact' : '');
      const span = document.createElement('span');
      span.innerHTML = html; // texto fixo do próprio app (não vem de fora)
      const btn = document.createElement('button');
      btn.textContent = 'Entendi';
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        box.remove();
        api.invoke('tips:dismiss', key);
      });
      box.append(span, btn);
      (opts.container || document.body).appendChild(box);
    });
  }

  window.CaniveteTip = { show };
})();
