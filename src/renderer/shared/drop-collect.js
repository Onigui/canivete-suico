'use strict';
/**
 * Lê o que foi solto numa tela (arquivos do Explorer, imagens do navegador, textos e links)
 * e devolve { paths, texts, blobs } para a Prateleira guardar.
 */
(function () {
  const MAX_BLOB = 300 * 1024 * 1024;

  /** Tem algo que dá para guardar? (para decidir se aceita o arraste) */
  function accepts(dt) {
    if (!dt) return false;
    const t = [...(dt.types || [])];
    return t.includes('Files') || t.includes('text/plain') || t.includes('text/uri-list');
  }

  async function collect(dt) {
    const out = { paths: [], texts: [], blobs: [] };
    if (!dt) return out;
    for (const f of [...(dt.files || [])]) {
      let p = '';
      try {
        p = window.canivete.pathForFile(f) || '';
      } catch {
        p = '';
      }
      if (p) out.paths.push(p);
      else if (f.size > 0 && f.size <= MAX_BLOB) out.blobs.push({ name: f.name || 'arquivo', bytes: new Uint8Array(await f.arrayBuffer()) });
    }
    if (!out.paths.length && !out.blobs.length) {
      const uri = (dt.getData('text/uri-list') || '').split(/\r?\n/).filter((l) => l && !l.startsWith('#'));
      const plain = dt.getData('text/plain');
      if (plain && plain.trim()) out.texts.push(plain);
      else if (uri.length) out.texts.push(uri[0]);
    }
    return out;
  }

  window.DropCollect = { accepts, collect };
})();
