'use strict';
/** Regras puras do Tradutor no lugar (sem Electron), testáveis com node --test. */

const LANGS = {
  auto: 'Detectar sozinho',
  pt: 'Português',
  en: 'Inglês',
  es: 'Espanhol',
  fr: 'Francês',
  de: 'Alemão',
  it: 'Italiano'
};

/** Quais modelos de leitura de texto usar para o idioma de origem. */
function ocrLangsFor(from) {
  switch (from) {
    case 'en':
      return ['eng'];
    case 'pt':
      return ['por'];
    case 'es':
      return ['spa'];
    default:
      return ['eng', 'por', 'spa']; // automático e outros idiomas com alfabeto latino
  }
}

/**
 * Agrupa as linhas lidas em parágrafos (para traduzir com contexto e desenhar cada bloco no lugar certo).
 * Linhas do mesmo parágrafo (segundo o OCR) ficam juntas; parágrafos muito próximos não são unidos.
 * @param lines [{ text, bbox:{x0,y0,x1,y1}, paragraph:{x0,y0,x1,y1} }]
 */
function groupParagraphs(lines) {
  const groups = [];
  let prev = null;
  for (const l of lines) {
    const key = l.paragraph ? `${l.paragraph.x0},${l.paragraph.y0},${l.paragraph.x1},${l.paragraph.y1}` : null;
    let g = groups.length ? groups[groups.length - 1] : null;
    const h = l.bbox.y1 - l.bbox.y0;
    // novo parágrafo: o OCR disse que é outro, ou o espaço vertical é maior que o de uma linha comum
    // (o OCR às vezes junta parágrafos separados por uma linha em branco)
    const gap = prev ? l.bbox.y0 - prev.bbox.y1 : 0;
    const prevH = prev ? prev.bbox.y1 - prev.bbox.y0 : h;
    const bigGap = prev && gap > 0.7 * Math.max(h, prevH);
    const otherColumn = prev && (l.bbox.y0 < prev.bbox.y0 || Math.abs(l.bbox.x0 - prev.bbox.x0) > 4 * Math.max(h, prevH));
    if (!g || g.key !== key || bigGap || otherColumn) {
      g = { key, lines: [], bbox: { ...l.bbox } };
      groups.push(g);
    }
    prev = l;
    g.lines.push(l);
    g.bbox.x0 = Math.min(g.bbox.x0, l.bbox.x0);
    g.bbox.y0 = Math.min(g.bbox.y0, l.bbox.y0);
    g.bbox.x1 = Math.max(g.bbox.x1, l.bbox.x1);
    g.bbox.y1 = Math.max(g.bbox.y1, l.bbox.y1);
  }
  return groups.map((g) => ({
    text: joinLines(g.lines.map((l) => l.text)),
    bbox: g.bbox,
    lineHeight: g.lines.reduce((s, l) => s + (l.bbox.y1 - l.bbox.y0), 0) / g.lines.length,
    lineCount: g.lines.length
  }));
}

/** Junta linhas de um parágrafo, desfazendo hifenização de quebra de linha ("infor-\nmação" → "informação"). */
function joinLines(lines) {
  let out = '';
  for (const raw of lines) {
    const t = raw.trim();
    if (!t) continue;
    if (!out) out = t;
    else if (/[A-Za-zÀ-ÿ]-$/.test(out)) out = out.slice(0, -1) + t;
    else out += ' ' + t;
  }
  return out;
}

/** Texto parece só números/símbolos (não vale traduzir)? */
function isTranslatable(text) {
  return /[A-Za-zÀ-ÿ]{2,}/.test(text);
}

/** Lê a resposta do tradutor do Google (formato [[["tradução","original",...],...],null,"en",...]). */
function parseGoogle(json) {
  if (!Array.isArray(json) || !Array.isArray(json[0])) throw new Error('resposta inesperada');
  const text = json[0].map((seg) => (Array.isArray(seg) ? seg[0] || '' : '')).join('');
  return { text, detected: typeof json[2] === 'string' ? json[2] : null };
}

/** Lê a resposta do MyMemory ({ responseData: { translatedText } }). */
function parseMyMemory(json) {
  const t = json && json.responseData && json.responseData.translatedText;
  if (typeof t !== 'string') throw new Error('resposta inesperada');
  if (/MYMEMORY WARNING|QUERY LENGTH LIMIT/i.test(t)) throw new Error(t);
  return { text: t, detected: null };
}

/** Cor de fundo predominante (mediana) e cor de texto que contrasta, a partir de pixels RGB da borda do bloco. */
function blockColors(pixels) {
  if (!pixels || !pixels.length) return { bg: '#ffffff', fg: '#1b1b1b' };
  const ch = (i) => pixels.map((p) => p[i]).sort((a, b) => a - b)[Math.floor(pixels.length / 2)];
  const [r, g, b] = [ch(0), ch(1), ch(2)];
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  const hex = '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
  return { bg: hex, fg: lum > 140 ? '#1b1b1b' : '#f5f5f5' };
}

module.exports = { LANGS, ocrLangsFor, groupParagraphs, joinLines, isTranslatable, parseGoogle, parseMyMemory, blockColors };
