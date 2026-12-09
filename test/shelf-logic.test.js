'use strict';
const test = require('node:test');
const assert = require('node:assert');
const L = require('../src/shared/shelf-logic');

test('texto solto vira link ou texto', () => {
  assert.deepStrictEqual(L.classifyText('  https://www.mercadolivre.com.br/ofertas  '), { kind: 'link', text: 'https://www.mercadolivre.com.br/ofertas', name: 'mercadolivre.com.br/ofertas' });
  assert.strictEqual(L.classifyText('www.g1.com').text, 'https://www.g1.com');
  const t = L.classifyText('Rua das Flores, 123\nBotucatu - SP');
  assert.strictEqual(t.kind, 'text');
  assert.strictEqual(t.name, 'Rua das Flores, 123');
  assert.strictEqual(L.classifyText('veja https://x.com aqui').kind, 'text');
  assert.strictEqual(L.classifyText('   '), null);
  assert.strictEqual(L.classifyText(null), null);
});

test('nomes curtos e caminho', () => {
  assert.strictEqual(L.baseName('C:\\Users\\gui\\Documentos\\contrato.pdf'), 'contrato.pdf');
  assert.strictEqual(L.baseName('C:\\Users\\gui\\Fotos\\'), 'Fotos');
  assert.strictEqual(L.baseName('/home/x/a.txt'), 'a.txt');
  assert.ok(L.textName('a'.repeat(100)).endsWith('…'));
  assert.ok(L.textName('a'.repeat(100)).length <= 58);
});

test('tamanho em português', () => {
  assert.strictEqual(L.formatSize(980), '980 B');
  assert.strictEqual(L.formatSize(12 * 1024), '12 KB');
  assert.strictEqual(L.formatSize(3.4 * 1024 * 1024), '3,4 MB');
  assert.strictEqual(L.formatSize(2 * 1024 * 1024), '2 MB');
  assert.strictEqual(L.formatSize(1.25 * 1024 ** 3), '1,3 GB');
  assert.strictEqual(L.formatSize(-1), '');
});

test('nome de arquivo seguro', () => {
  assert.strictEqual(L.safeFileName('foto: "praia"?.png'), 'foto_ _praia__.png');
  assert.strictEqual(L.safeFileName('CON.txt'), '_CON.txt');
  assert.strictEqual(L.safeFileName('...'), 'arquivo');
  assert.strictEqual(L.safeFileName('', 'imagem.png'), 'imagem.png');
});

test('duplicados: mesmo arquivo com outra grafia, mesmo texto', () => {
  const items = [
    { kind: 'file', path: 'C:\\Docs\\A.pdf' },
    { kind: 'text', text: 'oi' },
    { kind: 'file', path: 'C:\\app\\prateleira\\img.png', owned: true }
  ];
  assert.ok(L.isDuplicate(items, { path: 'c:/docs/a.pdf' }));
  assert.ok(!L.isDuplicate(items, { path: 'C:\\Docs\\B.pdf' }));
  assert.ok(L.isDuplicate(items, { kind: 'text', text: 'oi' }));
  assert.ok(!L.isDuplicate(items, { kind: 'link', text: 'oi' }));
});

test('resumo do rodapé', () => {
  assert.strictEqual(L.summary([]), 'Vazia');
  assert.strictEqual(L.summary([{ kind: 'file', size: 2048 }]), '1 item (2 KB)');
  assert.strictEqual(L.summary([{ kind: 'file', size: 1024 * 1024 }, { kind: 'text' }, { kind: 'link' }]), '3 itens · 1 arquivo (1 MB)');
});

test('prateleira abre ao lado do ícone, do lado com espaço', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1040 };
  const size = { width: 280, height: 340 };
  const meio = L.besideIcon({ cx: 900, cy: 500 }, area, size);
  assert.strictEqual(meio.x, 946);
  const direita = L.besideIcon({ cx: 1864, cy: 400 }, area, size);
  assert.ok(direita.x + 280 <= 1864 - 40, 'na borda direita abre à esquerda do ícone');
  const topo = L.besideIcon({ cx: 1864, cy: 40 }, area, size);
  assert.strictEqual(topo.y, 4, 'não sai pelo topo');
});
