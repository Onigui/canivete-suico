'use strict';
/**
 * Texto formatado das notas: só deixa passar formatação simples (negrito, itálico, sublinhado,
 * riscado, marca-texto, listas, quebras de linha). Qualquer outra coisa vira texto puro.
 * Roda no navegador (usa DOMParser).
 */
(function () {
  const KEEP = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'BR', 'DIV', 'P', 'UL', 'OL', 'LI', 'SPAN', 'MARK']);
  const COLOR = /^(rgba?\([\d\s.,%]+\)|#[0-9a-f]{3,8}|[a-z]+)$/i;

  function clean(node, doc) {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE) continue;
      if (child.nodeType !== Node.ELEMENT_NODE) {
        child.remove();
        continue;
      }
      clean(child, doc);
      if (!KEEP.has(child.tagName)) {
        // desembrulha: mantém o texto de dentro, descarta a etiqueta
        child.replaceWith(...child.childNodes);
        continue;
      }
      const bg = child.tagName === 'SPAN' ? child.style.backgroundColor : '';
      for (const attr of [...child.attributes]) child.removeAttribute(attr.name);
      if (bg && COLOR.test(bg.replace(/\s+/g, ' ').trim())) child.style.backgroundColor = bg;
      if (child.tagName === 'SPAN' && !child.getAttribute('style')) child.replaceWith(...child.childNodes);
    }
  }

  function sanitize(html) {
    const doc = new DOMParser().parseFromString(`<div>${String(html || '')}</div>`, 'text/html');
    const root = doc.body.firstChild;
    if (!root) return '';
    clean(root, doc);
    return root.innerHTML;
  }

  function fromPlain(text) {
    const div = document.createElement('div');
    div.textContent = String(text || '');
    return div.innerHTML.replace(/\n/g, '<br>');
  }

  window.RichText = { sanitize, fromPlain };
})();
