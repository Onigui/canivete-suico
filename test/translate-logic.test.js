'use strict';
const test = require('node:test');
const assert = require('node:assert');
const T = require('../src/shared/translate-logic');

test('modelos de leitura conforme o idioma de origem', () => {
  assert.deepStrictEqual(T.ocrLangsFor('en'), ['eng']);
  assert.deepStrictEqual(T.ocrLangsFor('auto'), ['eng', 'por', 'spa']);
  assert.deepStrictEqual(T.ocrLangsFor('fr'), ['eng', 'por', 'spa']);
});

test('agrupa linhas em parágrafos e calcula o retângulo de cada um', () => {
  const p1 = { x0: 0, y0: 0, x1: 300, y1: 60 };
  const p2 = { x0: 0, y0: 100, x1: 200, y1: 130 };
  const g = T.groupParagraphs([
    { text: 'Your download has', bbox: { x0: 5, y0: 2, x1: 280, y1: 25 }, paragraph: p1 },
    { text: 'finished.', bbox: { x0: 5, y0: 32, x1: 120, y1: 56 }, paragraph: p1 },
    { text: 'Open file', bbox: { x0: 8, y0: 102, x1: 190, y1: 128 }, paragraph: p2 }
  ]);
  assert.strictEqual(g.length, 2);
  assert.strictEqual(g[0].text, 'Your download has finished.');
  assert.deepStrictEqual(g[0].bbox, { x0: 5, y0: 2, x1: 280, y1: 56 });
  assert.strictEqual(g[0].lineCount, 2);
  assert.strictEqual(g[1].text, 'Open file');
});

test('desfaz hifenização de fim de linha', () => {
  assert.strictEqual(T.joinLines(['A configu-', 'ração foi salva']), 'A configuração foi salva');
  assert.strictEqual(T.joinLines(['well-known', 'issue']), 'well-known issue');
});

test('não traduz o que é só número ou símbolo', () => {
  assert.ok(!T.isTranslatable('12:45 — 99%'));
  assert.ok(T.isTranslatable('Settings'));
});

test('lê as respostas dos tradutores', () => {
  const g = T.parseGoogle([[['Olá mundo. ', 'Hello world. ', null, null, 10], ['Como vai?', 'How are you?', null, null, 10]], null, 'en']);
  assert.deepStrictEqual(g, { text: 'Olá mundo. Como vai?', detected: 'en' });
  assert.throws(() => T.parseGoogle({}));
  assert.strictEqual(T.parseMyMemory({ responseData: { translatedText: 'Olá' } }).text, 'Olá');
  assert.throws(() => T.parseMyMemory({ responseData: { translatedText: 'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS' } }));
});

test('cores do bloco: fundo do original e texto que contrasta', () => {
  const branco = Array(20).fill([250, 250, 250]);
  assert.deepStrictEqual(T.blockColors(branco), { bg: '#fafafa', fg: '#1b1b1b' });
  const escuro = Array(20).fill([30, 32, 40]);
  assert.strictEqual(T.blockColors(escuro).fg, '#f5f5f5');
});

test('separa parágrafos que o OCR juntou (linha em branco entre eles)', () => {
  const para = { x0: 0, y0: 0, x1: 600, y1: 200 }; // o OCR disse que é um parágrafo só
  const g = T.groupParagraphs([
    { text: 'Your download has finished.', bbox: { x0: 30, y0: 35, x1: 613, y1: 70 }, paragraph: para },
    { text: 'Click here to open the file and', bbox: { x0: 32, y0: 125, x1: 660, y1: 160 }, paragraph: para },
    { text: 'check the new settings.', bbox: { x0: 32, y0: 170, x1: 526, y1: 205 }, paragraph: para }
  ]);
  assert.strictEqual(g.length, 2);
  assert.strictEqual(g[0].text, 'Your download has finished.');
  assert.strictEqual(g[1].text, 'Click here to open the file and check the new settings.');
});
