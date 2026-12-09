'use strict';
/**
 * Regras puras da Prateleira (sem Electron): classificar o que foi solto, nomes, tamanhos e duplicados.
 * Funciona no processo principal (require) e nas telas (window.ShelfLogic).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ShelfLogic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const URL_RE = /^(https?:\/\/|www\.)[^\s]+$/i;

  /** Texto solto/colado: link (uma única URL) ou texto comum. Devolve null se vazio. */
  function classifyText(raw) {
    const text = String(raw == null ? '' : raw).replace(/\r\n/g, '\n').trim();
    if (!text) return null;
    if (!text.includes('\n') && URL_RE.test(text)) {
      const url = /^www\./i.test(text) ? 'https://' + text : text;
      return { kind: 'link', text: url, name: linkName(url) };
    }
    return { kind: 'text', text, name: textName(text) };
  }

  /** "site.com.br/caminho/curto" sem "https://" e "www.", até ~60 caracteres. */
  function linkName(url) {
    let s = String(url).replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/$/, '');
    try {
      s = decodeURI(s);
    } catch {
      /* mantém como veio */
    }
    return s.length > 60 ? s.slice(0, 57) + '…' : s;
  }

  /** Primeira linha do texto, encurtada. */
  function textName(text) {
    const first = String(text).trim().split('\n')[0].replace(/\s+/g, ' ');
    return first.length > 60 ? first.slice(0, 57) + '…' : first;
  }

  /** Último pedaço de um caminho do Windows ou Unix. */
  function baseName(p) {
    const parts = String(p).replace(/[\\/]+$/, '').split(/[\\/]/);
    return parts[parts.length - 1] || String(p);
  }

  /** Tamanho no jeito brasileiro: 980 B, 12 KB, 3,4 MB, 1,2 GB. */
  function formatSize(bytes) {
    const n = Number(bytes);
    if (!Number.isFinite(n) || n < 0) return '';
    if (n < 1024) return `${n} B`;
    const units = ['KB', 'MB', 'GB', 'TB'];
    let v = n / 1024;
    let i = 0;
    while (v >= 1024 && i < units.length - 1) {
      v /= 1024;
      i++;
    }
    const txt = v >= 100 || i === 0 ? String(Math.round(v)) : v.toFixed(1).replace('.', ',').replace(/,0$/, '');
    return `${txt} ${units[i]}`;
  }

  /** Nome seguro para gravar no disco (imagem arrastada do navegador, colada etc.). */
  function safeFileName(name, fallback = 'arquivo') {
    let s = String(name || '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/^[.\s]+|[.\s]+$/g, '');
    if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s)) s = '_' + s;
    if (!s) s = fallback;
    return s.length > 120 ? s.slice(0, 120) : s;
  }

  /** Mesmo arquivo do Windows? (sem diferenciar maiúsculas e barras) */
  function samePath(a, b) {
    const norm = (p) => String(p).replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase();
    return norm(a) === norm(b);
  }

  /** Já existe na prateleira? Arquivo pelo caminho, texto/link pelo conteúdo. */
  function isDuplicate(items, cand) {
    return items.some((it) => {
      if (cand.path && it.path && !it.owned) return samePath(it.path, cand.path);
      if (cand.text != null && it.text != null) return it.kind === cand.kind && it.text === cand.text;
      return false;
    });
  }

  /** Resumo para o rodapé: "3 itens · 2 arquivos (14 MB)". */
  function summary(items) {
    if (!items.length) return 'Vazia';
    const files = items.filter((i) => i.kind === 'file' || i.kind === 'folder');
    const total = files.reduce((s, i) => s + (Number(i.size) || 0), 0);
    let txt = `${items.length} ${items.length === 1 ? 'item' : 'itens'}`;
    if (files.length && files.length !== items.length) txt += ` · ${files.length} ${files.length === 1 ? 'arquivo' : 'arquivos'}`;
    if (total) txt += ` (${formatSize(total)})`;
    return txt;
  }

  /** Onde abrir a prateleira ao lado do ícone (centro cx,cy) sem sair da área útil. */
  function besideIcon({ cx, cy }, area, size, gap = 46) {
    const right = area.x + area.width - cx;
    const left = cx - area.x;
    let x = right >= size.width + gap + 8 || right >= left ? cx + gap : cx - gap - size.width;
    let y = cy - Math.round(size.height / 2);
    x = Math.min(Math.max(x, area.x + 4), area.x + area.width - size.width - 4);
    y = Math.min(Math.max(y, area.y + 4), area.y + area.height - size.height - 4);
    return { x: Math.round(x), y: Math.round(y), width: size.width, height: size.height };
  }

  return { classifyText, linkName, textName, baseName, formatSize, safeFileName, samePath, isDuplicate, summary, besideIcon };
});
